# ShopSnap · prompt (ชุดเดียวใช้ทั้ง Baseline · โมเดลที่เทรน · Serving benchmark)

- โมเดลที่เทรน: `shopsnap` (LoRA) · Baseline: `Qwen/Qwen3-VL-2B-Instruct` ไม่มี adapter
- `temperature` = 0 · `max_tokens` = 160 · `logprobs: true` · `top_logprobs: 1`
- `image_size` = **320**: แปลงภาพเป็น RGB → ขยายให้ด้านยาว = 320 พิกเซล คงสัดส่วน (PIL BICUBIC)
  → เข้ารหัส JPEG quality 95 → base64 data URL (ภาพ 60 × 80 → 240 × 320)
- ค่าในรายการมาจาก `labels.json` (ค่าที่พบในชุดเทรน แถวที่ 1,000–8,999)
- ฉบับอ่านด้วยเครื่อง: `prompt.json`

## System prompt

```text
You are ShopSnap, a product tagging assistant for an online fashion marketplace.
Look at the product photo and reply with exactly one JSON object and nothing else, with the keys in this order: category, gender, colour, description.
- category: exactly one of: Accessories, Apparel, Footwear, Free Items, Personal Care, Sporting Goods
- gender: exactly one of: Boys, Girls, Men, Unisex, Women
- colour: exactly one of: Beige, Black, Blue, Bronze, Brown, Burgundy, Charcoal, Coffee Brown, Copper, Cream, Gold, Green, Grey, Grey Melange, Khaki, Lavender, Magenta, Maroon, Mauve, Metallic, Multi, Mushroom Brown, Mustard, Navy Blue, Nude, Off White, Olive, Orange, Peach, Pink, Purple, Red, Rose, Rust, Sea Green, Silver, Skin, Steel, Tan, Taupe, Teal, Turquoise Blue, White, Yellow
- description: one short English sentence that names the product (brand, colour and type).
Copy the label values exactly as written above.
```

## User message

1. ภาพ (`image_url`)
2. ข้อความ: `Return one JSON object with keys category, gender, colour, description.`

## คำตอบที่คาดหวัง (`raw.text`)

```json
{"category": "Apparel", "gender": "Men", "colour": "Navy Blue", "description": "..."}
```

## Body ที่ส่งผ่าน NGINX (`POST /v1/chat/completions`)

```json
{
  "model": "shopsnap",
  "messages": [
    {
      "role": "system",
      "content": "<system prompt above>"
    },
    {
      "role": "user",
      "content": [
        {
          "type": "image_url",
          "image_url": {
            "url": "data:image/jpeg;base64,<image resized to image_size>"
          }
        },
        {
          "type": "text",
          "text": "Return one JSON object with keys category, gender, colour, description."
        }
      ]
    }
  ],
  "temperature": 0,
  "max_tokens": 160,
  "logprobs": true,
  "top_logprobs": 1,
  "stream": false
}
```
