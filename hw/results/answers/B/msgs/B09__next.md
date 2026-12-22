# B09 status: DONE (yolo3)
- Block text said YOLO11s (Track A template) but project = Track B -> ai/train/train.py is a Qwen3-VL-2B LoRA trainer.
- `python train.py prepare` -> data (~/hw/data/shopsnap/rows.jsonl+images) + ~/hw/results/train/{split.json,labels.json,prompt.md,prompt.json,DATA-CARD.md}
- `torchrun --standalone --nproc_per_node 2 train.py train` -> train-log.csv (per step), val-log.csv (per epoch, val_metric=acc_mean), train-config.json, model-card.json, curves.png, weights/adapter/ + weights/adapter.tar.gz; epoch ckpts in ~/hw/work/train/ckpt (resumable)
- Tested on CPU: --smoke, torchrun 2-proc gloo, prepare on real HF dataset, kill+resume. venv/.smoke removed afterwards.
- NOT done here (belongs to B10 run_eval.py via NGINX): val_predictions.jsonl baseline+trained with truth.
