#!/usr/bin/env python3
"""ShopSnap (problem 4 · track B) — LoRA fine-tune of Qwen/Qwen3-VL-2B-Instruct.

One VLM answers every field as one JSON object:
    {"category": ..., "gender": ..., "colour": ..., "description": ...}
Baseline (per PROBLEM.md §3) = the same base model WITHOUT an adapter, same prompt / image_size /
temperature 0 / max_tokens 160 -> no baseline checkpoint is produced here, it is the base model.

Sub-commands
    prepare   download ashraq/fashion-product-images-small, keep ONLY rows 1,000-8,999 (train, 8,000)
              and 9,000-9,999 (val, 1,000); write images + rows.jsonl to --data-dir and
              split.json · labels.json · prompt.md · prompt.json · DATA-CARD.md to --results-dir.
    train     (default) LoRA training, DDP when started with torchrun (2 GPUs):
                  torchrun --standalone --nproc_per_node 2 train.py train
              live logs while running (flushed every line):
                  train-log.csv  tag,ts_utc,step,epoch,train_loss,lr,gpu_mem_mb     (1 row / optimizer step)
                  val-log.csv    tag,ts_utc,epoch,step,val_loss,val_metric         (1 row / epoch,
                                 val_metric = acc_mean on validation, 1 decimal, PROBLEM.md §6)
              end: selects the epoch with the best val acc_mean (validation only), writes
                  weights/adapter/ · weights/adapter.tar.gz (Release asset) · train-config.json ·
                  model-card.json · curves.png
    --smoke   2 epochs · 16 train images · 8 val images · CPU · tiny randomly initialised Qwen3-VL
              (same architecture/processor, no 4 GB download) · writes into ai/train/.smoke/

Environment (required for real runs): NONCE · STUDENT_TAG · SEED
    SEED must equal int(sha256(NONCE)[:8], 16) (README "ค่าที่ได้จาก nonce"); every log row carries tag=STUDENT_TAG.
Paths: --results-dir (env RESULTS_DIR, default ~/hw/results/train) · --data-dir (env DATA_DIR,
default ~/hw/data/shopsnap) · --work-dir (env WORK_DIR, default ~/hw/work/train, epoch checkpoints).
"""
import argparse
import csv
import datetime as dt
import hashlib
import io
import json
import math
import os
import random
import shutil
import sys
import tarfile
import time

MODEL = "Qwen/Qwen3-VL-2B-Instruct"
DATASET = "ashraq/fashion-product-images-small"
TRAIN_ROWS = (1000, 9000)   # rows 1,000-8,999 (end exclusive)
VAL_ROWS = (9000, 10000)    # rows 9,000-9,999
N_TRAIN, N_VAL = 8000, 1000
USER_TEXT = "Return one JSON object with keys category, gender, colour, description."
MAX_TOKENS = 160
JPEG_QUALITY = 95
LORA_TARGETS = ["q_proj", "k_proj", "v_proj", "o_proj", "gate_proj", "up_proj", "down_proj"]
TRAIN_LOG_COLS = ["tag", "ts_utc", "step", "epoch", "train_loss", "lr", "gpu_mem_mb"]
VAL_LOG_COLS = ["tag", "ts_utc", "epoch", "step", "val_loss", "val_metric"]
HERE = os.path.dirname(os.path.abspath(__file__))


# ============================================================ small helpers
def utc_now():
    return dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.%f")[:-3] + "Z"


def sha256_file(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def seed_from_nonce(nonce):
    return int(hashlib.sha256(nonce.encode()).hexdigest()[:8], 16)


def resolve_identity(smoke):
    """tag / nonce / seed from env (NONCE · STUDENT_TAG · SEED)."""
    nonce = os.environ.get("NONCE", "").strip()
    tag = os.environ.get("STUDENT_TAG", "").strip()
    seed_env = os.environ.get("SEED", "").strip()
    seed = int(seed_env) if seed_env else (seed_from_nonce(nonce) if nonce else None)
    if nonce and seed != seed_from_nonce(nonce):
        sys.exit(f"SEED={seed} does not match sha256(NONCE)[:8] = {seed_from_nonce(nonce)}")
    if smoke:
        return tag or "smoke-tag", nonce or "", 0 if seed is None else seed
    missing = [k for k, v in (("NONCE", nonce), ("STUDENT_TAG", tag), ("SEED", seed)) if v in ("", None)]
    if missing:
        sys.exit(f"missing env: {', '.join(missing)} (export NONCE STUDENT_TAG SEED)")
    if nonce[:6] not in tag:
        print(f"WARNING: STUDENT_TAG {tag!r} does not contain nonce6 {nonce[:6]!r}", flush=True)
    return tag, nonce, seed


def norm(s):
    return "" if s is None else str(s).strip()


def write_json(path, obj):
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(obj, f, ensure_ascii=False, indent=2)
        f.write("\n")
    os.replace(tmp, path)


def answer_text(row):
    """Training target = exactly the JSON the system expects (key order fixed)."""
    return json.dumps({"category": row["category"], "gender": row["gender"],
                       "colour": row["colour"], "description": row["description"]}, ensure_ascii=False)


# ============================================================ prompt (shared by baseline / trained / serving)
def system_prompt(labels):
    def lst(k):
        return ", ".join(labels[k])
    return (
        "You are ShopSnap, a product tagging assistant for an online fashion marketplace.\n"
        "Look at the product photo and reply with exactly one JSON object and nothing else, "
        "with the keys in this order: category, gender, colour, description.\n"
        f"- category: exactly one of: {lst('category')}\n"
        f"- gender: exactly one of: {lst('gender')}\n"
        f"- colour: exactly one of: {lst('colour')}\n"
        "- description: one short English sentence that names the product (brand, colour and type).\n"
        "Copy the label values exactly as written above."
    )


def write_prompt_files(results_dir, labels, image_size):
    sp = system_prompt(labels)
    spec = {
        "system": sp,
        "user_text": USER_TEXT,
        "image_size": image_size,
        "image_preprocess": f"RGB · resize so the LONGER side = image_size keeping aspect ratio (PIL BICUBIC) "
                            f"· encode JPEG quality {JPEG_QUALITY} · base64 data URL",
        "max_tokens": MAX_TOKENS,
        "temperature": 0,
        "logprobs": True,
        "top_logprobs": 1,
        "models": {"trained": "shopsnap", "baseline": MODEL},
    }
    write_json(os.path.join(results_dir, "prompt.json"), spec)
    body = {
        "model": "shopsnap",
        "messages": [
            {"role": "system", "content": "<system prompt above>"},
            {"role": "user", "content": [
                {"type": "image_url", "image_url": {"url": "data:image/jpeg;base64,<image resized to image_size>"}},
                {"type": "text", "text": USER_TEXT}]}],
        "temperature": 0, "max_tokens": MAX_TOKENS, "logprobs": True, "top_logprobs": 1, "stream": False,
    }
    md = f"""# ShopSnap · prompt (ชุดเดียวใช้ทั้ง Baseline · โมเดลที่เทรน · Serving benchmark)

- โมเดลที่เทรน: `shopsnap` (LoRA) · Baseline: `{MODEL}` ไม่มี adapter
- `temperature` = 0 · `max_tokens` = {MAX_TOKENS} · `logprobs: true` · `top_logprobs: 1`
- `image_size` = **{image_size}**: แปลงภาพเป็น RGB → ขยายให้ด้านยาว = {image_size} พิกเซล คงสัดส่วน (PIL BICUBIC)
  → เข้ารหัส JPEG quality {JPEG_QUALITY} → base64 data URL (ภาพ 60 × 80 → {round(60 * image_size / 80)} × {image_size})
- ค่าในรายการมาจาก `labels.json` (ค่าที่พบในชุดเทรน แถวที่ 1,000–8,999)
- ฉบับอ่านด้วยเครื่อง: `prompt.json`

## System prompt

```text
{sp}
```

## User message

1. ภาพ (`image_url`)
2. ข้อความ: `{USER_TEXT}`

## คำตอบที่คาดหวัง (`raw.text`)

```json
{{"category": "Apparel", "gender": "Men", "colour": "Navy Blue", "description": "..."}}
```

## Body ที่ส่งผ่าน NGINX (`POST /v1/chat/completions`)

```json
{json.dumps(body, ensure_ascii=False, indent=2)}
```
"""
    with open(os.path.join(results_dir, "prompt.md"), "w", encoding="utf-8") as f:
        f.write(md)


def load_image(path, image_size):
    """Exactly what the serving side sends: resize longer side -> image_size, JPEG q95 round-trip."""
    from PIL import Image
    img = Image.open(path).convert("RGB")
    w, h = img.size
    s = image_size / max(w, h)
    img = img.resize((max(1, round(w * s)), max(1, round(h * s))), Image.BICUBIC)
    buf = io.BytesIO()
    img.save(buf, format="JPEG", quality=JPEG_QUALITY)
    buf.seek(0)
    out = Image.open(buf).convert("RGB")
    out.load()
    return out


# ============================================================ prepare
def count_table(rows, key):
    c = {}
    for r in rows:
        c[r[key] or "(ว่าง)"] = c.get(r[key] or "(ว่าง)", 0) + 1
    return dict(sorted(c.items(), key=lambda kv: (-kv[1], kv[0])))


def labels_from(train_rows):
    return {k: sorted({r[k] for r in train_rows if r[k]}) for k in ("category", "gender", "colour")}


def write_data_card(results_dir, train_rows, val_rows, labels, license_info, meta):
    def table(key, title):
        tr, va = count_table(train_rows, key), count_table(val_rows, key)
        keys = list(tr) + [k for k in va if k not in tr]
        lines = [f"### {title}", "", "| ค่า | train | val |", "|---|---:|---:|"]
        lines += [f"| {k} | {tr.get(k, 0)} | {va.get(k, 0)} |" for k in keys]
        lines += [f"| **รวม** | **{len(train_rows)}** | **{len(val_rows)}** |", ""]
        return "\n".join(lines)

    def sizes(rows):
        c = {}
        for r in rows:
            k = f"{r['width']} × {r['height']}"
            c[k] = c.get(k, 0) + 1
        return ", ".join(f"{k}: {v}" for k, v in sorted(c.items(), key=lambda kv: -kv[1]))

    unseen = {k: sorted({r[k] for r in val_rows if r[k]} - set(labels[k])) for k in labels}
    missing = {k: sum(1 for r in train_rows + val_rows if not r[k])
               for k in ("category", "gender", "colour", "description")}
    md = f"""# DATA-CARD · ShopSnap (โจทย์ 4 · แทร็ก B)

| เรื่อง | ค่า |
|---|---|
| Dataset | [`{DATASET}`](https://huggingface.co/datasets/{DATASET}) split `train` (ทั้งหมด {meta['n_total']:,} แถว) |
| revision | `{meta.get('revision') or '-'}` |
| สัญญาอนุญาต | {license_info} |
| ชุดเทรน | แถวที่ 1,000–8,999 = **{len(train_rows):,}** ชิ้น |
| Validation | แถวที่ 9,000–9,999 = **{len(val_rows):,}** ชิ้น |
| แถวที่ห้ามใช้ | 0–999 และ ≥ 10,000 — สคริปต์ไม่บันทึกแถวเหล่านี้ลงดิสก์เลย |
| `id` | คอลัมน์ `id` ของ Dataset (product id) |
| `sha256` ใน `split.json` | sha256 ของไฟล์ภาพ JPG ต้นฉบับ (byte ตามที่อยู่ใน Dataset ไม่ถอด/บีบอัดใหม่) |
| เฉลย | `category` ← `masterCategory` · `gender` ← `gender` · `colour` ← `baseColour` · `description` (เป้าหมายตอนเทรน) ← `productDisplayName` |
| ขนาดภาพ train | {sizes(train_rows)} |
| ขนาดภาพ val | {sizes(val_rows)} |
| ค่าว่าง (train+val) | {', '.join(f'{k}: {v}' for k, v in missing.items())} |
| ค่าใน val ที่ไม่พบในชุดเทรน | {'; '.join(f'{k}: {v}' for k, v in unseen.items() if v) or 'ไม่มี'} |
| `labels.json` | category {len(labels['category'])} ค่า · gender {len(labels['gender'])} ค่า · colour {len(labels['colour'])} ค่า (จากชุดเทรนเท่านั้น) |
| สร้างเมื่อ | {utc_now()} · tag `{meta['tag']}` |

{table('category', 'จำนวนภาพต่อ category (masterCategory)')}
{table('gender', 'จำนวนภาพต่อ gender')}
{table('colour', 'จำนวนภาพต่อ colour (baseColour)')}
## ข้อสังเกต

- ภาพเล็กมาก (ส่วนใหญ่ 60 × 80) จึงขยายเป็น `image_size` ก่อนเข้าโมเดล (ดู `prompt.md`)
- คลาสไม่สมดุล: ดูตารางข้างบน · ค่าที่หายากใน `colour` เป็นแหล่งความผิดพลาดหลัก
- ชุดวัดผลลับ 200 ภาพไม่อยู่ในไฟล์นี้และไม่ถูกใช้ตอนเทรน/เลือก checkpoint/ปรับ prompt
"""
    with open(os.path.join(results_dir, "DATA-CARD.md"), "w", encoding="utf-8") as f:
        f.write(md)


def cmd_prepare(a):
    from datasets import Image as HFImage
    from datasets import load_dataset
    from PIL import Image

    tag, nonce, seed = resolve_identity(a.smoke)
    os.makedirs(a.results_dir, exist_ok=True)
    img_dir = os.path.join(a.data_dir, "images")
    os.makedirs(img_dir, exist_ok=True)

    ds = load_dataset(DATASET, split="train")
    n_total = len(ds)
    if n_total != 44072:
        print(f"WARNING: split train has {n_total} rows (PROBLEM.md says 44,072)", flush=True)
    revision = None
    license_info = "ไม่ระบุในหน้า Dataset — ต้นทาง Kaggle *Fashion Product Images (Small)* (Param Aggarwal) · ตรวจด้วยตาในหน้า Dataset ก่อนส่ง"
    try:
        from huggingface_hub import HfApi
        info = HfApi().dataset_info(DATASET)
        revision = info.sha
        lic = (info.card_data or {}).get("license") if info.card_data else None
        if lic:
            license_info = f"`{lic}` (จาก card ของ Dataset บน Hugging Face · ตรวจด้วยตาแล้วบันทึกที่นี่)"
    except Exception as e:  # noqa: BLE001
        print(f"WARNING: cannot read dataset info: {e}", flush=True)

    ds = ds.cast_column("image", HFImage(decode=False))
    sub = ds.select(range(TRAIN_ROWS[0], VAL_ROWS[1]))       # ONLY rows 1,000-9,999 are ever touched
    rows, seen = [], set()
    for off, r in enumerate(sub):
        row_no = TRAIN_ROWS[0] + off
        split = "train" if row_no < TRAIN_ROWS[1] else "val"
        rid = str(r["id"])
        if rid in seen:
            rid = f"{rid}_r{row_no}"
        seen.add(rid)
        data = r["image"]["bytes"]
        if data is None:
            with open(r["image"]["path"], "rb") as f:
                data = f.read()
        im = Image.open(io.BytesIO(data))
        ext = {"JPEG": "jpg", "PNG": "png"}.get(im.format, "jpg")
        rel = f"images/{rid}.{ext}"
        with open(os.path.join(a.data_dir, rel), "wb") as f:
            f.write(data)
        rows.append({"id": rid, "row": row_no, "split": split, "file": rel,
                     "sha256": hashlib.sha256(data).hexdigest(), "width": im.size[0], "height": im.size[1],
                     "category": norm(r["masterCategory"]), "gender": norm(r["gender"]),
                     "colour": norm(r["baseColour"]), "description": norm(r["productDisplayName"])})
    with open(os.path.join(a.data_dir, "rows.jsonl"), "w", encoding="utf-8") as f:
        for r in rows:
            f.write(json.dumps(r, ensure_ascii=False) + "\n")

    train_rows = [r for r in rows if r["split"] == "train"]
    val_rows = [r for r in rows if r["split"] == "val"]
    assert len(train_rows) == N_TRAIN and len(val_rows) == N_VAL, (len(train_rows), len(val_rows))
    write_json(os.path.join(a.results_dir, "split.json"),
               {"train": [{"id": r["id"], "sha256": r["sha256"]} for r in train_rows],
                "val": [{"id": r["id"], "sha256": r["sha256"]} for r in val_rows]})
    labels = labels_from(train_rows)
    write_json(os.path.join(a.results_dir, "labels.json"), labels)
    write_prompt_files(a.results_dir, labels, a.image_size)
    write_data_card(a.results_dir, train_rows, val_rows, labels, license_info,
                    {"n_total": n_total, "revision": revision, "tag": tag})
    print(f"prepared {len(train_rows)} train + {len(val_rows)} val -> {a.data_dir} · "
          f"split.json/labels.json/prompt.md/DATA-CARD.md -> {a.results_dir}", flush=True)


def make_synthetic_data(data_dir, n_train=16, n_val=8, seed=0):
    """Smoke-only stand-in when the real dataset has not been prepared (offline CPU test)."""
    from PIL import Image, ImageDraw
    rnd = random.Random(seed)
    os.makedirs(os.path.join(data_dir, "images"), exist_ok=True)
    cats = [("Apparel", "Men", "Navy Blue", "Shirt"), ("Footwear", "Women", "White", "Shoes"),
            ("Accessories", "Unisex", "Black", "Watch"), ("Personal Care", "Women", "Pink", "Lipstick")]
    rgb = {"Navy Blue": (20, 30, 90), "White": (240, 240, 240), "Black": (10, 10, 10), "Pink": (240, 120, 170)}
    rows = []
    for i in range(n_train + n_val):
        c, g, col, kind = cats[i % len(cats)]
        img = Image.new("RGB", (60, 80), (250, 250, 250))
        d = ImageDraw.Draw(img)
        d.rectangle([rnd.randint(5, 15), rnd.randint(5, 20), rnd.randint(40, 55), rnd.randint(55, 75)], fill=rgb[col])
        rel = f"images/syn{i:03d}.jpg"
        path = os.path.join(data_dir, rel)
        img.save(path, quality=90)
        rows.append({"id": f"syn{i:03d}", "row": i, "split": "train" if i < n_train else "val", "file": rel,
                     "sha256": sha256_file(path), "width": 60, "height": 80, "category": c, "gender": g,
                     "colour": col, "description": f"Synthetic {g} {col} {kind}"})
    with open(os.path.join(data_dir, "rows.jsonl"), "w", encoding="utf-8") as f:
        for r in rows:
            f.write(json.dumps(r) + "\n")


# ============================================================ answer parsing / metric (PROBLEM.md §6)
def parse_answer(text):
    """DESIGN.md §2.4 step 1: strip code fence -> JSON object with 4 string fields, else None."""
    t = (text or "").strip()
    if t.startswith("```"):
        t = t.split("\n", 1)[1] if "\n" in t else ""
        if t.rstrip().endswith("```"):
            t = t.rstrip()[:-3]
    t = t.strip()
    try:
        obj = json.loads(t)
    except Exception:  # noqa: BLE001
        i, j = t.find("{"), t.rfind("}")
        if i < 0 or j <= i:
            return None
        try:
            obj = json.loads(t[i:j + 1])
        except Exception:  # noqa: BLE001
            return None
    if not isinstance(obj, dict) or not all(isinstance(obj.get(k), str)
                                            for k in ("category", "gender", "colour", "description")):
        return None
    return obj


def score_counts(pred_texts, rows):
    """-> [n_cat_ok, n_gender_ok, n_colour_ok, n_items]; null answer = wrong in every field."""
    c = [0, 0, 0, len(rows)]
    for txt, r in zip(pred_texts, rows):
        a = parse_answer(txt)
        if a is None:
            continue
        for i, k in enumerate(("category", "gender", "colour")):
            if a[k].strip().lower() == r[k].strip().lower():
                c[i] += 1
    return c


def acc_from_counts(c):
    m = max(c[3], 1)
    accs = [c[i] / m * 100 for i in range(3)]
    return {"acc_category": round(accs[0], 1), "acc_gender": round(accs[1], 1),
            "acc_colour": round(accs[2], 1), "acc_mean": round(sum(accs) / 3, 1), "M": c[3]}


# ============================================================ model
def build_model(a, device):
    import torch
    from peft import LoraConfig, get_peft_model
    from transformers import AutoConfig, Qwen3VLForConditionalGeneration

    if a.tiny_model:   # smoke: same architecture, random weights, tiny dims (no checkpoint download)
        cfg = AutoConfig.from_pretrained(a.base_model)
        t, v = cfg.text_config, cfg.vision_config
        t.hidden_size, t.intermediate_size, t.num_hidden_layers = 64, 128, 2
        t.num_attention_heads, t.num_key_value_heads, t.head_dim = 4, 2, 16
        rp = dict(getattr(t, "rope_parameters", None) or getattr(t, "rope_scaling", None) or {})
        rp["mrope_section"] = [4, 2, 2]                          # sums to head_dim / 2
        if getattr(t, "rope_parameters", None) is not None:
            t.rope_parameters = rp
        else:
            t.rope_scaling = rp
        v.depth, v.hidden_size, v.intermediate_size, v.num_heads = 2, 64, 128, 4
        v.out_hidden_size, v.deepstack_visual_indexes = 64, [0]
        model = Qwen3VLForConditionalGeneration(cfg).to(torch.float32)
    else:
        dtype = torch.bfloat16 if device.type == "cuda" else torch.float32
        model = Qwen3VLForConditionalGeneration.from_pretrained(a.base_model, dtype=dtype,
                                                                attn_implementation="sdpa")
    model.to(device)
    model.config.use_cache = False
    if a.grad_ckpt and device.type == "cuda":
        model.gradient_checkpointing_enable(gradient_checkpointing_kwargs={"use_reentrant": False})
        model.enable_input_require_grads()
    lcfg = LoraConfig(r=a.lora_rank, lora_alpha=a.lora_alpha, lora_dropout=a.lora_dropout,
                      target_modules=LORA_TARGETS, task_type="CAUSAL_LM")
    model = get_peft_model(model, lcfg)
    bad = [n for n, p in model.named_parameters() if p.requires_grad and ("visual" in n or "lora_" not in n)]
    assert not bad, f"only language-model LoRA weights may train, got {bad[:5]}"
    return model


# ============================================================ batching
class Batcher:
    """Turns rows into model inputs. Train: right padding, labels only on the answer JSON + <|im_end|>."""

    def __init__(self, processor, sys_prompt, image_size, data_dir):
        self.p, self.image_size, self.data_dir = processor, image_size, data_dir
        msgs = [{"role": "system", "content": sys_prompt},
                {"role": "user", "content": [{"type": "image"}, {"type": "text", "text": USER_TEXT}]}]
        self.prompt = processor.apply_chat_template(msgs, tokenize=False, add_generation_prompt=True)
        # prompt length WITHOUT image expansion (contains exactly one <|image_pad|>)
        self.n_prompt_text = len(processor.tokenizer(self.prompt, add_special_tokens=False)["input_ids"])
        self.merge = processor.image_processor.merge_size ** 2

    def images(self, rows):
        return [load_image(os.path.join(self.data_dir, r["file"]), self.image_size) for r in rows]

    def train_batch(self, rows):
        import torch
        texts = [self.prompt + answer_text(r) + "<|im_end|>\n" for r in rows]
        enc = self.p(text=texts, images=self.images(rows), return_tensors="pt", padding=True, padding_side="right")
        labels = enc["input_ids"].clone()
        labels[enc["attention_mask"] == 0] = -100
        n_img = (enc["image_grid_thw"].prod(dim=-1) // self.merge).tolist()
        for i, k in enumerate(n_img):
            labels[i, :self.n_prompt_text - 1 + int(k)] = -100
        enc["labels"] = labels
        return dict(enc)

    def gen_batch(self, rows):
        enc = self.p(text=[self.prompt] * len(rows), images=self.images(rows), return_tensors="pt",
                     padding=True, padding_side="left")
        return dict(enc)


class MicroBatches:
    """Dataset whose item i is one collated micro-batch (lets DataLoader workers do image work)."""

    def __init__(self, batcher, rows, index_lists):
        self.b, self.rows, self.idx = batcher, rows, index_lists

    def __len__(self):
        return len(self.idx)

    def __getitem__(self, i):
        return self.b.train_batch([self.rows[j] for j in self.idx[i]])


def to_dev(batch, device):
    import torch
    return {k: (v.to(device, non_blocking=True) if torch.is_tensor(v) else v) for k, v in batch.items()}


# ============================================================ csv logs
class CsvLog:
    def __init__(self, path, cols):
        self.path, self.cols = path, cols
        new = not os.path.exists(path) or os.path.getsize(path) == 0
        self.f = open(path, "a", newline="", encoding="utf-8")
        self.w = csv.writer(self.f)
        if new:
            self.w.writerow(cols)
            self.f.flush()

    def row(self, values):
        self.w.writerow(values)
        self.f.flush()
        os.fsync(self.f.fileno())

    def close(self):
        self.f.close()


def truncate_csv(path, key, max_value):
    """On resume: drop rows of a crashed partial epoch (they are re-run and re-logged)."""
    if not os.path.exists(path):
        return
    with open(path, newline="", encoding="utf-8") as f:
        rows = list(csv.DictReader(f))
        cols = rows[0].keys() if rows else None
    if not rows:
        return
    keep = [r for r in rows if int(float(r[key])) <= max_value]
    if len(keep) != len(rows):
        shutil.copy(path, path + f".before-resume-{int(time.time())}")
        with open(path, "w", newline="", encoding="utf-8") as f:
            w = csv.DictWriter(f, fieldnames=list(cols))
            w.writeheader()
            w.writerows(keep)


def read_csv(path):
    if not os.path.exists(path):
        return []
    with open(path, newline="", encoding="utf-8") as f:
        return list(csv.DictReader(f))


def plot_curves(results_dir, title):
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    tr = read_csv(os.path.join(results_dir, "train-log.csv"))
    va = read_csv(os.path.join(results_dir, "val-log.csv"))
    fig, (ax1, ax2) = plt.subplots(1, 2, figsize=(13, 4.8))
    if tr:
        xs = [int(r["step"]) for r in tr]
        ys = [float(r["train_loss"]) for r in tr]
        w = max(1, min(25, len(ys) // 10 or 1))
        sm = [sum(ys[max(0, i - w + 1):i + 1]) / len(ys[max(0, i - w + 1):i + 1]) for i in range(len(ys))]
        ax1.plot(xs, ys, color="#9db8e0", lw=0.7, label="train loss (per optimizer step)")
        ax1.plot(xs, sm, color="#1f5fbf", lw=2, label=f"train loss (moving avg {w})")
    if va:
        vx = [int(r["step"]) for r in va]
        ax1.plot(vx, [float(r["val_loss"]) for r in va], "o-", color="#d9480f", lw=2, label="val loss (per epoch)")
        ax2.plot([int(r["epoch"]) for r in va], [float(r["val_metric"]) for r in va], "o-", color="#2b8a3e", lw=2)
        for r in va:
            ax2.annotate(r["val_metric"], (int(r["epoch"]), float(r["val_metric"])), textcoords="offset points",
                         xytext=(0, 8), ha="center", color="#2b8a3e", fontweight="bold")
    ax1.set_xlabel("optimizer step")
    ax1.set_ylabel("cross-entropy (answer tokens)")
    ax1.set_ylim(bottom=0)
    ax1.grid(alpha=0.3)
    ax1.legend()
    ax2.set_xlabel("epoch")
    ax2.set_ylabel("acc_mean on validation (%)")
    ax2.set_ylim(0, 100)
    ax2.grid(alpha=0.3)
    ax2.set_title("val_metric = acc_mean")
    fig.suptitle(title)
    fig.tight_layout()
    fig.savefig(os.path.join(results_dir, "curves.png"), dpi=120)
    plt.close(fig)


def make_tarball(src_dir, tar_path, arcname="adapter"):
    """Deterministic tar.gz (sorted names, fixed mtime/owner) so sha256 is stable."""
    import gzip
    tmp = tar_path + ".tmp"
    with open(tmp, "wb") as raw, gzip.GzipFile(filename="", mode="wb", fileobj=raw, mtime=0) as gz, \
            tarfile.open(fileobj=gz, mode="w") as tar:
        for name in sorted(os.listdir(src_dir)):
            p = os.path.join(src_dir, name)
            ti = tar.gettarinfo(p, arcname=f"{arcname}/{name}")
            ti.mtime, ti.uid, ti.gid, ti.uname, ti.gname = 0, 0, 0, "", ""
            with open(p, "rb") as f:
                tar.addfile(ti, f)
    os.replace(tmp, tar_path)


# ============================================================ train
def cmd_train(a):
    import torch
    import torch.distributed as dist
    import transformers
    from transformers import AutoProcessor, get_cosine_schedule_with_warmup

    tag, nonce, seed = resolve_identity(a.smoke)
    world = int(os.environ.get("WORLD_SIZE", "1"))
    rank = int(os.environ.get("RANK", "0"))
    local_rank = int(os.environ.get("LOCAL_RANK", "0"))
    ddp = world > 1
    if a.device == "auto":
        a.device = "cuda" if torch.cuda.is_available() else "cpu"
    if a.device == "cuda":
        torch.cuda.set_device(local_rank)
        device = torch.device("cuda", local_rank)
    else:
        device = torch.device("cpu")
    if ddp:
        dist.init_process_group("nccl" if device.type == "cuda" else "gloo")
    main_proc = rank == 0

    def log(msg):
        if main_proc:
            print(f"[{utc_now()}] {msg}", flush=True)

    def barrier():
        if ddp:
            dist.barrier()

    def allreduce(vals):
        t = torch.tensor(vals, dtype=torch.float64, device=device)
        if ddp:
            dist.all_reduce(t)
        return t.tolist()

    random.seed(seed)
    torch.manual_seed(seed)
    transformers.set_seed(seed)

    # ---------------- data
    rows_path = os.path.join(a.data_dir, "rows.jsonl")
    if not os.path.exists(rows_path):
        if not a.smoke:
            sys.exit(f"{rows_path} not found — run `python train.py prepare` first")
        if main_proc:
            make_synthetic_data(a.data_dir, seed=seed)
            log(f"smoke: no prepared data, generated synthetic images in {a.data_dir}")
        barrier()
    rows = [json.loads(line) for line in open(rows_path, encoding="utf-8")]
    train_rows = [r for r in rows if r["split"] == "train"]
    val_rows = [r for r in rows if r["split"] == "val"]
    if a.limit_train:
        train_rows = train_rows[:a.limit_train]
    if a.limit_val:
        val_rows = val_rows[:a.limit_val]
    if not a.smoke and not a.limit_train and not a.limit_val:
        assert len(train_rows) == N_TRAIN and len(val_rows) == N_VAL, (len(train_rows), len(val_rows))
        assert all(TRAIN_ROWS[0] <= r["row"] < TRAIN_ROWS[1] for r in train_rows)
        assert all(VAL_ROWS[0] <= r["row"] < VAL_ROWS[1] for r in val_rows)
    os.makedirs(a.results_dir, exist_ok=True)
    os.makedirs(a.work_dir, exist_ok=True)
    labels_path = os.path.join(a.results_dir, "labels.json")
    if main_proc and (a.smoke or not os.path.exists(labels_path)):
        write_json(labels_path, labels_from([r for r in rows if r["split"] == "train"]))
    barrier()
    labels = json.load(open(labels_path, encoding="utf-8"))
    if main_proc:
        write_prompt_files(a.results_dir, labels, a.image_size)
    sys_prompt = system_prompt(labels)

    processor = AutoProcessor.from_pretrained(a.base_model)
    batcher = Batcher(processor, sys_prompt, a.image_size, a.data_dir)

    # ---------------- schedule
    global_bs = a.batch_size * world * a.grad_accum
    steps_per_epoch = len(train_rows) // global_bs
    if steps_per_epoch < 1:
        sys.exit(f"train set {len(train_rows)} < global batch {global_bs}")
    total_steps = steps_per_epoch * a.epochs
    warmup = a.warmup_steps if a.warmup_steps >= 0 else max(1, round(0.03 * total_steps))

    if a.workers > 0:   # DataLoader workers pass tensors through /dev/shm (Docker default = 64 MB)
        try:
            st = os.statvfs("/dev/shm")
            shm_free = st.f_bavail * st.f_frsize
        except OSError:
            shm_free = 0
        if shm_free < (1 << 30):
            log(f"WARNING: /dev/shm free {shm_free / 2 ** 20:.0f} MB < 1 GiB -> --workers 0 (images processed in main proc)")
            a.workers = 0

    model = build_model(a, device)
    n_total =sum(p.numel() for p in model.parameters())
    n_train = sum(p.numel() for p in model.parameters() if p.requires_grad)
    params = [p for p in model.parameters() if p.requires_grad]
    opt = torch.optim.AdamW(params, lr=a.lr, weight_decay=0.0, betas=(0.9, 0.999))
    sched = get_cosine_schedule_with_warmup(opt, warmup, total_steps)
    peft_model = model
    if ddp:
        from torch.nn.parallel import DistributedDataParallel as DDP
        model = DDP(model, device_ids=[local_rank] if device.type == "cuda" else None)

    # ---------------- resume (epoch granularity)
    from peft import set_peft_model_state_dict
    ckpt_root = os.path.join(a.work_dir, "ckpt")
    last_path = os.path.join(ckpt_root, "last.json")
    state = {"step": 0, "epoch": 0, "train_seconds": 0.0, "history": []}
    if os.path.exists(last_path) and not a.fresh:
        state = json.load(open(last_path))
        e = state["epoch"]
        from safetensors.torch import load_file
        sd = load_file(os.path.join(ckpt_root, f"epoch-{e}", "adapter", "adapter_model.safetensors"))
        set_peft_model_state_dict(peft_model, sd)
        st = torch.load(os.path.join(ckpt_root, f"epoch-{e}", "optim.pt"), map_location="cpu", weights_only=False)
        opt.load_state_dict(st["opt"])
        sched.load_state_dict(st["sched"])
        log(f"RESUME after epoch {e} (step {state['step']})")
        if main_proc:
            truncate_csv(os.path.join(a.results_dir, "train-log.csv"), "step", state["step"])
            truncate_csv(os.path.join(a.results_dir, "val-log.csv"), "epoch", e)
    elif main_proc:
        shutil.rmtree(ckpt_root, ignore_errors=True)
        for f in ("train-log.csv", "val-log.csv"):
            p = os.path.join(a.results_dir, f)
            if os.path.exists(p):
                os.replace(p, p + f".old-{int(time.time())}")
    os.makedirs(ckpt_root, exist_ok=True)
    barrier()

    cfg = {
        "tag": tag, "base_model": a.base_model, "method": "lora", "seed": seed,
        "epochs": a.epochs, "batch_size": global_bs, "learning_rate": a.lr, "image_size": a.image_size,
        "lora_rank": a.lora_rank, "gpus": world if device.type == "cuda" else 0,
        "selected_checkpoint": None,
        "nonce": nonce, "per_device_batch_size": a.batch_size, "grad_accum": a.grad_accum,
        "lora_alpha": a.lora_alpha, "lora_dropout": a.lora_dropout, "lora_target_modules": LORA_TARGETS,
        "lora_scope": "language model only (vision encoder + lm_head frozen)",
        "optimizer": "AdamW(wd=0)", "scheduler": "cosine", "warmup_steps": warmup,
        "steps_per_epoch": steps_per_epoch, "total_steps": total_steps,
        "precision": "bf16" if device.type == "cuda" else "fp32", "gradient_checkpointing": bool(a.grad_ckpt),
        "loss": "cross-entropy on answer JSON + <|im_end|> tokens only",
        "dataset": DATASET, "train_rows": "1000-8999", "val_rows": "9000-9999",
        "n_train": len(train_rows), "n_val": len(val_rows), "val_metric": "acc_mean (PROBLEM.md §6)",
        "max_tokens": MAX_TOKENS, "temperature": 0, "parallel": "DDP" if ddp else "single",
        "smoke": bool(a.smoke), "tiny_random_model": bool(a.tiny_model),
        "versions": {"torch": torch.__version__, "transformers": transformers.__version__,
                     "peft": __import__("peft").__version__},
        "started_utc": utc_now(), "finished_utc": None,
    }
    cfg_path = os.path.join(a.results_dir, "train-config.json")
    if main_proc:
        write_json(cfg_path, cfg)
    log(f"params {n_total:,} · trainable LoRA {n_train:,} ({100 * n_train / n_total:.3f}%) · world {world} · "
        f"{len(train_rows)} train / {len(val_rows)} val · global batch {global_bs} · {steps_per_epoch} steps/epoch · "
        f"{total_steps} steps · warmup {warmup}")

    tlog = CsvLog(os.path.join(a.results_dir, "train-log.csv"), TRAIN_LOG_COLS) if main_proc else None
    vlog = CsvLog(os.path.join(a.results_dir, "val-log.csv"), VAL_LOG_COLS) if main_proc else None

    # ---------------- evaluation (sharded over ranks, summed with all_reduce)
    @torch.no_grad()
    def evaluate():
        model.eval()
        mine = val_rows[rank::world]
        loss_sum, tok = 0.0, 0
        for i in range(0, len(mine), a.eval_batch_size):
            b = to_dev(batcher.train_batch(mine[i:i + a.eval_batch_size]), device)
            k = int((b["labels"][:, 1:] != -100).sum())
            out = peft_model(**b)
            loss_sum += out.loss.item() * k
            tok += k
        gen_rows = val_rows[:a.val_gen_n] if a.val_gen_n else val_rows
        mine_g = gen_rows[rank::world]
        texts = []
        tk = processor.tokenizer
        for i in range(0, len(mine_g), a.eval_batch_size):
            chunk = mine_g[i:i + a.eval_batch_size]
            b = to_dev(batcher.gen_batch(chunk), device)
            out = peft_model.generate(**b, max_new_tokens=MAX_TOKENS, do_sample=False, use_cache=True,
                                      pad_token_id=tk.pad_token_id, eos_token_id=[tk.convert_tokens_to_ids("<|im_end|>"),
                                                                                  tk.eos_token_id])
            texts += tk.batch_decode(out[:, b["input_ids"].shape[1]:], skip_special_tokens=True)
        c = score_counts(texts, mine_g)
        s = allreduce([loss_sum, tok] + c)
        model.train()
        return s[0] / max(s[1], 1), acc_from_counts([int(x) for x in s[2:]]), texts[:3]

    # ---------------- loop
    t_start = time.time() - state["train_seconds"]
    epoch_times = []
    model.train()
    stopped_early = None
    for epoch in range(state["epoch"] + 1, a.epochs + 1):
        t_ep = time.time()
        order = list(range(len(train_rows)))
        random.Random(seed + epoch).shuffle(order)
        micro = []   # this rank's micro-batches, in optimizer-step order
        for s in range(steps_per_epoch):
            g = order[s * global_bs:(s + 1) * global_bs]
            for m in range(a.grad_accum):
                mb = g[m * a.batch_size * world:(m + 1) * a.batch_size * world]
                micro.append(mb[rank * a.batch_size:(rank + 1) * a.batch_size])
        loader = torch.utils.data.DataLoader(MicroBatches(batcher, train_rows, micro), batch_size=None,
                                             shuffle=False, num_workers=a.workers,
                                             pin_memory=device.type == "cuda",
                                             persistent_workers=False, prefetch_factor=2 if a.workers else None)
        acc_loss, acc_tok = 0.0, 0
        if device.type == "cuda":
            torch.cuda.reset_peak_memory_stats(device)
        for mi, batch in enumerate(loader):
            batch = to_dev(batch, device)
            k = int((batch["labels"][:, 1:] != -100).sum())
            last_micro = (mi + 1) % a.grad_accum == 0
            ctx = model.no_sync() if (ddp and not last_micro) else _nullctx()
            with ctx:
                out = model(**batch)
                (out.loss / a.grad_accum).backward()
            acc_loss += out.loss.item() * k
            acc_tok += k
            if not last_micro:
                continue
            torch.nn.utils.clip_grad_norm_(params, 1.0)
            opt.step()
            sched.step()
            opt.zero_grad(set_to_none=True)
            state["step"] += 1
            lr = sched.get_last_lr()[0]
            mem = torch.cuda.max_memory_allocated(device) / 2 ** 20 if device.type == "cuda" else 0.0
            red = allreduce([acc_loss, acc_tok])
            mem_max = mem
            if ddp:
                mt = torch.tensor([mem], device=device)
                dist.all_reduce(mt, op=dist.ReduceOp.MAX)
                mem_max = mt.item()
            train_loss = red[0] / max(red[1], 1)
            acc_loss, acc_tok = 0.0, 0
            if device.type == "cuda":
                torch.cuda.reset_peak_memory_stats(device)
            if main_proc:
                tlog.row([tag, utc_now(), state["step"], epoch, f"{train_loss:.6f}", f"{lr:.6e}", f"{mem_max:.0f}"])
                if state["step"] % a.print_every == 0 or state["step"] == 1:
                    el = time.time() - t_start
                    done = state["step"] - (epoch - 1) * steps_per_epoch
                    log(f"epoch {epoch}/{a.epochs} step {state['step']}/{total_steps} loss {train_loss:.4f} "
                        f"lr {lr:.2e} mem {mem_max:.0f} MB · elapsed {el / 60:.1f} min · "
                        f"epoch {100 * done / steps_per_epoch:.0f}%")
        # ------------ end of epoch: validation + checkpoint
        vloss, accs, sample = evaluate()
        state["epoch"] = epoch
        state["train_seconds"] = time.time() - t_start
        state["history"].append({"epoch": epoch, "step": state["step"], "val_loss": vloss, **accs})
        if main_proc:
            vlog.row([tag, utc_now(), epoch, state["step"], f"{vloss:.6f}", f"{accs['acc_mean']:.1f}"])
            log(f"VAL epoch {epoch}: val_loss {vloss:.4f} · {accs} · sample {sample[:1]}")
            ed = os.path.join(ckpt_root, f"epoch-{epoch}")
            shutil.rmtree(ed, ignore_errors=True)
            os.makedirs(ed)
            peft_model.save_pretrained(os.path.join(ed, "adapter"))
            torch.save({"opt": opt.state_dict(), "sched": sched.state_dict()}, os.path.join(ed, "optim.pt"))
            write_json(last_path + ".tmp2", state)
            os.replace(last_path + ".tmp2", last_path)
            plot_curves(a.results_dir, f"{a.base_model} + LoRA r={a.lora_rank} · {tag}")
        barrier()
        epoch_times.append(time.time() - t_ep)
        if a.max_train_minutes and epoch < a.epochs:
            proj = (time.time() - t_start) + sum(epoch_times) / len(epoch_times)
            if proj > a.max_train_minutes * 60:
                stopped_early = f"next epoch would end at {proj / 60:.1f} min > --max-train-minutes {a.max_train_minutes}"
                log(f"STOP after epoch {epoch}: {stopped_early}")
                break
    train_seconds = time.time() - t_start

    # ---------------- select checkpoint on validation only, export
    if main_proc:
        tlog.close()
        vlog.close()
        hist = state["history"]
        best = sorted(hist, key=lambda h: (-h["acc_mean"], h["val_loss"], h["epoch"]))[0]
        sel = f"epoch-{best['epoch']}"
        wdir = os.path.join(a.results_dir, "weights")
        adir = os.path.join(wdir, "adapter")
        shutil.rmtree(adir, ignore_errors=True)
        os.makedirs(wdir, exist_ok=True)
        shutil.copytree(os.path.join(ckpt_root, sel, "adapter"), adir)
        tar_path = os.path.join(wdir, "adapter.tar.gz")
        make_tarball(adir, tar_path)
        cfg.update({"selected_checkpoint": sel, "epochs_completed": state["epoch"], "stopped_early": stopped_early,
                    "finished_utc": utc_now(), "val_history": hist})
        write_json(cfg_path, cfg)
        card = {
            "tag": tag, "base_model": a.base_model, "train_seconds": round(train_seconds, 1),
            "best_epoch": best["epoch"],
            "files": [{"name": "adapter.tar.gz", "sha256": sha256_file(tar_path), "bytes": os.path.getsize(tar_path)}],
            "method": "lora", "lora_rank": a.lora_rank, "selected_checkpoint": sel,
            "served_name": "shopsnap", "baseline": f"{a.base_model} without adapter",
            "val_best": {k: best[k] for k in ("val_loss", "acc_category", "acc_gender", "acc_colour", "acc_mean")},
            "trainable_params": n_train, "total_params": n_total, "seed": seed,
        }
        write_json(os.path.join(a.results_dir, "model-card.json"), card)
        plot_curves(a.results_dir, f"{a.base_model} + LoRA r={a.lora_rank} · {tag} · selected {sel}")
        log(f"DONE in {train_seconds / 60:.1f} min · selected {sel} acc_mean {best['acc_mean']} · "
            f"adapter -> {adir} · {tar_path} sha256 {card['files'][0]['sha256'][:12]}")
    barrier()
    if ddp:
        dist.destroy_process_group()


class _nullctx:
    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False


# ============================================================ cli
def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("cmd", nargs="?", default="train", choices=["prepare", "train"])
    ap.add_argument("--smoke", action="store_true", help="2 epochs · 16 train / 8 val images · CPU · tiny model")
    ap.add_argument("--results-dir", default=os.environ.get("RESULTS_DIR"))
    ap.add_argument("--data-dir", default=os.environ.get("DATA_DIR"))
    ap.add_argument("--work-dir", default=os.environ.get("WORK_DIR"))
    ap.add_argument("--base-model", default=MODEL)
    ap.add_argument("--epochs", type=int, default=None, help="default 3 (smoke 2)")
    ap.add_argument("--batch-size", type=int, default=None, help="per-device micro batch (default 8, smoke 4)")
    ap.add_argument("--grad-accum", type=int, default=1)
    ap.add_argument("--lr", type=float, default=2e-4)
    ap.add_argument("--warmup-steps", type=int, default=-1, help="-1 = 3%% of total steps")
    ap.add_argument("--lora-rank", type=int, default=16)
    ap.add_argument("--lora-alpha", type=int, default=32)
    ap.add_argument("--lora-dropout", type=float, default=0.05)
    ap.add_argument("--image-size", type=int, default=320, help="longer image side fed to the model (px)")
    ap.add_argument("--eval-batch-size", type=int, default=None, help="default 32 (smoke 4)")
    ap.add_argument("--val-gen-n", type=int, default=0, help="val items generated for acc_mean each epoch (0 = all)")
    ap.add_argument("--limit-train", type=int, default=0)
    ap.add_argument("--limit-val", type=int, default=0)
    ap.add_argument("--workers", type=int, default=None, help="DataLoader workers per rank (default 4, smoke 0)")
    ap.add_argument("--no-grad-ckpt", dest="grad_ckpt", action="store_false")
    ap.add_argument("--device", default=None, choices=["auto", "cuda", "cpu"])
    ap.add_argument("--tiny-model", action="store_true", help="random tiny Qwen3-VL (smoke default)")
    ap.add_argument("--real-model", action="store_true", help="smoke with the real 2B checkpoint")
    ap.add_argument("--max-train-minutes", type=float, default=55.0,
                    help="stop at an epoch boundary if the next epoch would end after this (0 = off)")
    ap.add_argument("--print-every", type=int, default=20)
    ap.add_argument("--fresh", action="store_true", help="ignore checkpoints in --work-dir and start over")
    a = ap.parse_args()

    home = os.path.expanduser("~")
    smoke_root = os.path.join(HERE, ".smoke")
    if a.smoke:
        a.results_dir = a.results_dir or os.path.join(smoke_root, "results", "train")
        a.work_dir = a.work_dir or os.path.join(smoke_root, "work")
        a.data_dir = a.data_dir or os.path.join(smoke_root, "data")
        a.epochs = a.epochs or 2
        a.batch_size = a.batch_size or 4
        a.eval_batch_size = a.eval_batch_size or 4
        a.limit_train = a.limit_train or 16
        a.limit_val = a.limit_val or 8
        a.device = a.device or "cpu"
        a.workers = 0 if a.workers is None else a.workers
        a.tiny_model = not a.real_model
        a.max_train_minutes = 0
        a.print_every = 1
        a.fresh = True
    a.results_dir = os.path.abspath(a.results_dir or os.path.join(home, "hw", "results", "train"))
    a.data_dir = os.path.abspath(a.data_dir or os.path.join(home, "hw", "data", "shopsnap"))
    a.work_dir = os.path.abspath(a.work_dir or os.path.join(home, "hw", "work", "train"))
    a.epochs = a.epochs or 3
    a.batch_size = a.batch_size or 8
    a.eval_batch_size = a.eval_batch_size or 32
    a.workers = 4 if a.workers is None else a.workers
    a.device = a.device or "auto"
    if a.epochs < 1:
        sys.exit("--epochs must be >= 1")

    if a.cmd == "prepare":
        cmd_prepare(a)
    else:
        cmd_train(a)


if __name__ == "__main__":
    main()
