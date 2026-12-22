# DATA-CARD · ShopSnap (โจทย์ 4 · แทร็ก B)

| เรื่อง | ค่า |
|---|---|
| Dataset | [`ashraq/fashion-product-images-small`](https://huggingface.co/datasets/ashraq/fashion-product-images-small) split `train` (ทั้งหมด 44,072 แถว) |
| revision | `3859c76db2f6f3d3b9a3863345e3ccdbff75879d` |
| สัญญาอนุญาต | ไม่ระบุในหน้า Dataset — ต้นทาง Kaggle *Fashion Product Images (Small)* (Param Aggarwal) · ตรวจด้วยตาในหน้า Dataset ก่อนส่ง |
| ชุดเทรน | แถวที่ 1,000–8,999 = **8,000** ชิ้น |
| Validation | แถวที่ 9,000–9,999 = **1,000** ชิ้น |
| แถวที่ห้ามใช้ | 0–999 และ ≥ 10,000 — สคริปต์ไม่บันทึกแถวเหล่านี้ลงดิสก์เลย |
| `id` | คอลัมน์ `id` ของ Dataset (product id) |
| `sha256` ใน `split.json` | sha256 ของไฟล์ภาพ JPG ต้นฉบับ (byte ตามที่อยู่ใน Dataset ไม่ถอด/บีบอัดใหม่) |
| เฉลย | `category` ← `masterCategory` · `gender` ← `gender` · `colour` ← `baseColour` · `description` (เป้าหมายตอนเทรน) ← `productDisplayName` |
| ขนาดภาพ train | 60 × 80: 7993, 53 × 80: 3, 60 × 60: 2, 60 × 75: 1, 54 × 80: 1 |
| ขนาดภาพ val | 60 × 80: 1000 |
| ค่าว่าง (train+val) | category: 0, gender: 0, colour: 0, description: 0 |
| ค่าใน val ที่ไม่พบในชุดเทรน | ไม่มี |
| `labels.json` | category 6 ค่า · gender 5 ค่า · colour 44 ค่า (จากชุดเทรนเท่านั้น) |
| สร้างเมื่อ | 2026-12-21T22:56:13.293Z · tag `hw-38b-efupa7` |

### จำนวนภาพต่อ category (masterCategory)

| ค่า | train | val |
|---|---:|---:|
| Apparel | 3884 | 514 |
| Accessories | 2048 | 241 |
| Footwear | 1666 | 198 |
| Personal Care | 381 | 44 |
| Free Items | 19 | 2 |
| Sporting Goods | 2 | 1 |
| **รวม** | **8000** | **1000** |

### จำนวนภาพต่อ gender

| ค่า | train | val |
|---|---:|---:|
| Men | 3960 | 514 |
| Women | 3359 | 402 |
| Unisex | 399 | 41 |
| Boys | 161 | 28 |
| Girls | 121 | 15 |
| **รวม** | **8000** | **1000** |

### จำนวนภาพต่อ colour (baseColour)

| ค่า | train | val |
|---|---:|---:|
| Black | 1744 | 231 |
| White | 1001 | 118 |
| Blue | 907 | 100 |
| Brown | 601 | 85 |
| Grey | 501 | 48 |
| Red | 440 | 58 |
| Green | 391 | 51 |
| Pink | 352 | 41 |
| Navy Blue | 300 | 46 |
| Purple | 294 | 43 |
| Silver | 200 | 13 |
| Yellow | 143 | 10 |
| Beige | 142 | 20 |
| Maroon | 110 | 6 |
| Gold | 104 | 9 |
| Orange | 104 | 19 |
| Olive | 79 | 10 |
| Cream | 75 | 8 |
| Multi | 72 | 12 |
| Charcoal | 45 | 1 |
| Off White | 41 | 5 |
| Steel | 39 | 10 |
| Lavender | 35 | 1 |
| Peach | 30 | 6 |
| Grey Melange | 28 | 4 |
| Skin | 28 | 7 |
| Khaki | 27 | 4 |
| Magenta | 19 | 3 |
| Teal | 19 | 4 |
| Bronze | 18 | 0 |
| Tan | 17 | 6 |
| Rust | 13 | 4 |
| Copper | 12 | 4 |
| Metallic | 11 | 3 |
| Mustard | 11 | 0 |
| Turquoise Blue | 8 | 2 |
| Burgundy | 7 | 0 |
| Coffee Brown | 6 | 1 |
| Mauve | 6 | 2 |
| Mushroom Brown | 6 | 0 |
| Sea Green | 5 | 2 |
| Rose | 4 | 2 |
| Nude | 3 | 0 |
| Taupe | 2 | 1 |
| **รวม** | **8000** | **1000** |

## ข้อสังเกต

- ภาพเล็กมาก (ส่วนใหญ่ 60 × 80) จึงขยายเป็น `image_size` ก่อนเข้าโมเดล (ดู `prompt.md`)
- คลาสไม่สมดุล: ดูตารางข้างบน · ค่าที่หายากใน `colour` เป็นแหล่งความผิดพลาดหลัก
- ชุดวัดผลลับ 200 ภาพไม่อยู่ในไฟล์นี้และไม่ถูกใช้ตอนเทรน/เลือก checkpoint/ปรับ prompt
