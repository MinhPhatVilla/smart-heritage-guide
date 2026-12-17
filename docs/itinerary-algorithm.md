# Thuật Toán Lập Lịch Trình Du Lịch Di Sản Thông Minh (1 Ngày & Nhiều Ngày)

> **Tài liệu thiết kế kỹ thuật (Algorithm Specification)**  
> **Dự án:** Smart Heritage Guide — Hệ thống Hướng dẫn Du lịch Di sản Thông minh  
> **Mô hình lõi:** Multi-Day Context-Aware **TOPTW** (Team Orienteering Problem with Time Windows) giải bằng **Cluster-First, Route-Second + Iterated Local Search (ILS)** và **Dynamic Meal-Slot Insertion**  
> **Dữ liệu nền tảng:** Bộ nhãn chuẩn hóa & Vùng địa lý phân cấp tại [`tour_taxonomy.py`](../backend/app/services/tour_taxonomy.py) và [`tourTaxonomy.ts`](../mobile/src/constants/tourTaxonomy.ts)

---

## 1. Đặt bài toán & Lý do chọn mô hình TOPTW + ILS

Trong ứng dụng Smart Heritage Guide (hiện có **97 di tích** và **100+ quán ăn** trải rộng trên 5 vùng con của TP. Hồ Chí Minh mở rộng: Trung tâm Sài Gòn, Củ Chi – Cần Giờ, Bình Dương, Bà Rịa – Vũng Tàu, Côn Đảo — và sẵn sàng mở rộng ra toàn quốc), bài toán lập lịch trình **không phải là bài toán Người bán hàng (TSP)** thuần túy, bởi vì:

1. **Khách hàng không đi hết tất cả 97 điểm:** Với ngân sách $D \in [1..7]$ ngày và khung giờ mỗi ngày giới hạn (ví dụ `08:00 – 20:30`), thuật toán phải **tuyển chọn tập con tối ưu** mang lại trải nghiệm tốt nhất, đồng thời sắp xếp thứ tự di chuyển hợp lý.
2. **Ràng buộc khung giờ mở cửa phức tạp (Multiple Time Windows):** Nhiều bảo tàng/di tích đóng cửa nghỉ trưa (ví dụ `07:30 – 11:30 & 13:30 – 17:00`), trong khi đền chùa mở sớm và điểm dạo đêm chỉ đẹp từ `17:30` trở đi.
3. **Ngữ cảnh thực tế biến thiên theo thời gian (Context-Awareness):**
   - **Thời tiết:** Trời mưa hoặc nắng gắt giữa trưa (`11:30 – 14:30`) phải ưu tiên điểm `indoor` (bảo tàng, nhà thờ, dinh thự), né điểm `outdoor` (bãi biển, công viên, đồi núi).
   - **Khung giờ đẹp nhất:** Các điểm ngắm hoàng hôn (`sunset`) nên nằm cuối buổi chiều; điểm `evening` (phố đi bộ, cầu Ánh Sao, chợ đêm) nằm buổi tối.
   - **Bữa ăn đan xen:** Tự động chèn quán ăn sáng / trưa / cà phê / tối đúng khung giờ, đúng loại bữa (`meal_slots`) và **ít đi vòng nhất** trên tuyến đường giữa 2 di tích.
4. **Tính liên kết địa lý phân cấp & cô lập đảo:** Chọn vùng cha `hcm` sẽ tự động bao gồm toàn bộ vùng con `hcm.*`, nhưng **không được trộn** di tích trung tâm Q.1 chung 1 ngày với Vũng Tàu (~100 km) hay Côn Đảo (`access_type = "island"`).

Do đó, mô hình toán học chuẩn nhất là **Multi-Day Context-Aware TOPTW**, giải bằng phương pháp heuristic **Cluster-First, Route-Second + Iterated Local Search (ILS)** nhằm đảm bảo:
- **Thời gian phản hồi tức thì:** $< 80\text{ ms}$ trên 100–500 di tích (chạy mượt cả ở Backend FastAPI lẫn chế độ Offline-First trên Mobile).
- **100% nghiệm khả thi:** Không vi phạm giờ mở cửa, không vượt thời lượng ngày, không lẫn đảo/đất liền.
- **Minh bạch (Explainable AI):** Mỗi điểm dừng đều trả về lý do được chọn và khung giờ lý giải rõ ràng.

---

## 2. Kiến trúc Pipeline & Tích hợp Bộ nhãn chuẩn hóa

### 2.1. Luồng xử lý 5 pha

```mermaid
flowchart TD
    U["Người dùng chọn thông số<br/>(Số ngày D, Vùng zone_path, Sở thích, Nhịp độ, Phương tiện, Ngân sách)"]
    P1["Pha 1: Lọc ứng viên & Tiền xử lý Geo-Zone<br/>Prefix filter zone_path + Tách đảo + Ma trận di chuyển"]
    P2["Pha 2: Phân bổ vùng & Phân cụm theo D ngày<br/>1 ngày: Giữ 1 vùng đồng nhất | Nhiều ngày: Phân vùng con / K-Medoids"]
    P3["Pha 3: Giải TOPTW từng ngày bằng ILS<br/>Greedy Ratio Insertion -> Local Search (2-Opt, Relocate, Swap) -> Shake"]
    P4["Pha 4: Chèn bữa ăn động (Dynamic Meal-Slot)<br/>Neo sáng / trưa / cà phê / tối theo Detour Distance & meal_slots"]
    P5["Pha 5: Tinh chỉnh tuyến đường & Giải thích XAI<br/>OSRM/Mapbox routing + Lời giải thích 5 ngôn ngữ + Cảnh báo"]
    OUT["Lịch trình hoàn chỉnh theo từng ngày<br/>(Timeline, Bản đồ tuyến, Chi phí ước tính, Hỗ trợ Khóa/Đổi điểm)"]

    U --> P1 --> P2 --> P3 --> P4 --> P5 --> OUT
```

### 2.2. Ánh xạ trực tiếp từ dữ liệu Taxonomy đã chuẩn hóa

Mọi điểm đến và quán ăn đều đọc từ bộ nhãn kiểm soát sẵn (do Admin/Biên tập viên chọn bằng chip, không nhập text tự do):

| Trường dữ liệu (`tour_meta` / `restaurant`) | Kiểu chuẩn hóa | Vai trò trong thuật toán |
|---|---|---|
| `zone_path` | `"hcm.core"`, `"hcm.suburban"`, `"hcm.binh_duong"`, `"hcm.vung_tau"`, `"hcm.con_dao"` | Lọc phân cấp (chọn `hcm` tự khớp mọi `hcm.*`) và phân cụm từng ngày không nhảy vùng vô lý |
| `access_type` | `"mainland" \| "island"` | Ràng buộc cứng: tách biệt hoàn toàn lịch trình trên đảo (Côn Đảo) với đất liền |
| `space_type` | `"indoor" \| "semi_indoor" \| "outdoor"` | Thích ứng thời tiết (mưa / nắng gắt) và tránh nắng giữa trưa |
| `best_time_slots` | `["morning", "midday", "afternoon", "sunset", "evening"]` | Cộng/trừ điểm động theo khung giờ thực tế khách đặt chân tới điểm |
| `experience_tags` | `["history", "architecture", "museum", "spiritual", "beach_island", "nature_eco", "photo_checkin", "local_life", "nightlife"]` | Khớp sở thích người dùng và tính điểm đa dạng hóa chủ đề (tránh lặp nhàm chán) |
| `opening_windows` | `[[450, 690], [810, 1020]]` (phút từ 00:00) | Ràng buộc cứng kiểm tra điểm có mở cửa tại thời điểm đến & kết thúc tham quan |
| `recommended_visit_minutes` | `30 \| 45 \| 60 \| 90 \| 120 \| 180` | Tính thời lượng lưu trú (nhân hệ số nhịp độ `pace`) |
| `ticket_vnd` & `budget_tier` | Số nguyên VNĐ & `"free" \| "low" \| "medium" \| "high"` | Kiểm soát ngân sách tổng của lịch trình và thống kê chi phí ước tính |
| `restaurant.meal_slots` | `["breakfast", "lunch", "cafe", "dinner"]` | Chèn đúng quán ăn vào đúng khung bữa ăn trong ngày |

---

## 3. Mô hình toán học (Context-Aware TOPTW)

### 3.1. Ký hiệu & Biến quyết định

- Tập di tích ứng viên sau lọc: $V = \{1, 2, \dots, N\}$, điểm xuất phát mỗi ngày là $0$ (khách sạn / vị trí GPS hiện tại).
- Tập các ngày trong chuyến đi: $\mathcal{D} = \{1, 2, \dots, D\}$ với khung hoạt động $[T_{\text{start}}, T_{\text{end}}]$ (mặc định `08:00` = $480$ đến `20:30` = $1230$).
- Mỗi di tích $i \in V$ có:
  - Thời lượng tham quan hiệu chỉnh theo nhịp độ: $v_i = \text{round}(\text{recommended\_visit\_minutes}_i \times \lambda_{\text{pace}})$, với:
    - `relaxed` (Thong thả): $\lambda_{\text{pace}} = 1.20$, tối đa 4 điểm/ngày.
    - `balanced` (Cân bằng): $\lambda_{\text{pace}} = 1.00$, tối đa 5–6 điểm/ngày.
    - `packed` (Khám phá tối đa): $\lambda_{\text{pace}} = 0.85$, tối đa 7–8 điểm/ngày.
  - Tập khung giờ mở cửa: $\mathcal{W}_i = \{[a_{i,1}, b_{i,1}], [a_{i,2}, b_{i,2}], \dots\}$.
  - Thời gian di chuyển từ $i$ sang $j$: $\tau(i, j)$ (phút), phụ thuộc phương tiện `transport_mode`.
- Biến quyết định:
  - $y_{i,d} \in \{0, 1\}$: điểm $i$ có được thăm vào ngày $d$ hay không.
  - $x_{i,j,d} \in \{0, 1\}$: ngày $d$ có đi trực tiếp từ $i$ sang $j$ hay không.
  - $t_{i,d} \in [T_{\text{start}}, T_{\text{end}}]$: thời điểm bắt đầu tham quan điểm $i$ trong ngày $d$.

### 3.2. Hàm điểm lợi ích động theo ngữ cảnh (Context-Aware Utility Score)

Điểm giá trị của việc ghé thăm di tích $i$ vào thời điểm $t$ trong điều kiện thời tiết $w$ và lịch sử các điểm đã xếp trong ngày $H_d$ được xác định bởi:

$$
S(i, t, w, H_d) = \Big(
  0.30\, f_{\text{pref}}(i)
+ 0.20\, f_{\text{qual}}(i)
+ 0.15\, f_{\text{novel}}(i)
+ 0.15\, f_{\text{slot}}(i, t)
+ 0.12\, f_{\text{weather}}(i, w, t)
+ 0.08\, f_{\text{div}}(i, H_d)
\Big) \times B_{\text{must}}(i)
$$

Chi tiết từng thành phần (đều chuẩn hóa về $[0, 1]$):

1. **Độ khớp sở thích $f_{\text{pref}}(i)$:**
   - Nếu người dùng chọn `preferred_tags` $P \neq \emptyset$: dùng độ tương đồng Jaccard / tỷ lệ phủ:
     $$f_{\text{pref}}(i) = 0.25 + 0.75 \cdot \frac{|T_i \cap P|}{\min(|P|, |T_i|)}$$
   - Nếu khách không chọn thẻ cụ thể: $f_{\text{pref}}(i) = 0.70$ cho mọi điểm.
2. **Chất lượng & Tầm vóc di sản $f_{\text{qual}}(i)$:**
   - Kết hợp điểm đánh giá có trọng số Bayesian (tránh quán/điểm ít review bị lệch) và danh hiệu:
     $$f_{\text{qual}}(i) = \text{clamp}\!\left(0.65 \cdot \frac{r_i - 3.5}{1.5} + 0.15 \cdot \frac{\log(1 + c_i)}{\log(1 + 5000)} + 0.12 \cdot \mathbb{I}_{\text{UNESCO}} + 0.08 \cdot \mathbb{I}_{\text{QGĐB}},\; 0,\; 1\right)$$
3. **Độ mới mẻ $f_{\text{novel}}(i)$:**
   - $1.0$ nếu người dùng chưa từng check-in điểm $i$; $0.20$ nếu đã từng đi (hoặc loại hoàn toàn nếu `exclude_visited = true`).
4. **Độ khớp khung giờ đẹp $f_{\text{slot}}(i, t)$:**
   - Ánh xạ thời điểm $t$ sang khung giờ:
     - `morning`: `[05:30, 11:00)`
     - `midday`: `[11:00, 14:00)`
     - `afternoon`: `[14:00, 16:30)`
     - `sunset`: `[16:30, 18:15)`
     - `evening`: `[18:15, 23:00]`
   - Nếu khung giờ của $t$ nằm trong `best_time_slots` của $i$: $f_{\text{slot}} = 1.0$.
   - Nếu nằm ở khung giờ kề cận: $f_{\text{slot}} = 0.65$; nếu ngược hẳn (ví dụ xếp điểm `evening`/`nightlife` vào buổi sáng): $f_{\text{slot}} = 0.20$.
5. **Thích ứng thời tiết & Tránh nắng trưa $f_{\text{weather}}(i, w, t)$:**
   - Khi trời **mưa (`rain` / `storm`)**: `indoor = 1.0`, `semi_indoor = 0.55`, `outdoor = 0.10`.
   - Khi **nắng gắt (`hot`)** hoặc khung giờ **giữa trưa `[11:30, 14:15]`**: `indoor = 1.0`, `semi_indoor = 0.70`, `outdoor = 0.30`.
   - Khi trời **mát / đẹp (`clear` / `cloudy`)**: `outdoor = 1.0`, `semi_indoor = 0.90`, `indoor = 0.80`.
6. **Đa dạng hóa chủ đề $f_{\text{div}}(i, H_d)$:**
   - Tránh xếp 3 bảo tàng hoặc 3 ngôi chùa liên tiếp trong cùng 1 ngày:
     - Không trùng `category` với điểm ngay trước đó: $1.0$.
     - Trùng `category` với điểm ngay trước: $0.55$.
     - Đã có $\ge 2$ điểm cùng `category` trong ngày: $0.25$.
7. **Hệ số điểm bắt buộc $B_{\text{must}}(i)$:**
   - Bằng $2.5$ nếu $i \in \text{must\_include\_site\_ids}$ (điểm khách tự ghim cứng), ngược lại bằng $1.0$.

### 3.3. Hàm mục tiêu tổng thể

Tối đa hóa tổng giá trị trải nghiệm trên toàn bộ $D$ ngày, đồng thời trừ phạt thời gian di chuyển dư thừa và chuyển vùng xa:

$$
\max \sum_{d=1}^{D} \left[
  \sum_{i \in V_d} S(i, t_{i,d}, w_d, H_d)
  \;-\; \beta_{\text{travel}} \sum_{(i,j) \in E_d} \frac{\tau(i, j)}{60}
  \;-\; \beta_{\text{zone}} \cdot \text{ZoneSwitches}(d)
\right]
$$

Với $\beta_{\text{travel}} \approx 0.18$ (mỗi 1 giờ ngồi xe trừ tương đương 0.18 điểm) và $\beta_{\text{zone}} \approx 0.45$ (khuyến khích giữ mỗi ngày gọn trong 1 vùng con).

### 3.4. Hệ ràng buộc cứng (Hard Constraints)

1. **Không trùng lặp điểm:** $\sum_{d=1}^{D} y_{i,d} \le 1,\; \forall i \in V$.
2. **Mở cửa hợp lệ:** Với mỗi điểm $i$ ghé lúc $t_{i,d}$, phải tồn tại một khoảng $[a_{i,k}, b_{i,k}] \in \mathcal{W}_i$ sao cho:
   - Thời gian đến sớm tối đa cho phép chờ mở cửa: $\max(0, a_{i,k} - \text{arrival}_{i,d}) \le 20\text{ phút}$.
   - Thời gian bắt đầu tham quan $t_{i,d} = \max(\text{arrival}_{i,d}, a_{i,k})$.
   - Kết thúc tham quan trước khi đóng cửa: $t_{i,d} + v_i \le b_{i,k}$.
3. **Khung giờ ngày:** $T_{\text{start}} \le t_{i,d}$ và $t_{i,d} + v_i + \tau(i, \text{end}) \le T_{\text{end}} + 15$.
4. **Cô lập đảo (`access_type == "island"`):** Trong cùng một ngày $d$, mọi điểm $i \in V_d$ bắt buộc có cùng `access_type` (không thể đi xe máy từ Q.1 sang Côn Đảo trong cùng 1 ngày!).
5. **Giới hạn quãng đường di chuyển nội ngày:** Không chấp nhận 1 chặng đơn vượt quá $R_{\max}(\text{transport\_mode})$ (đi bộ $\le 3.5\text{ km}$, xe máy $\le 35\text{ km}$, ô tô $\le 65\text{ km}$ — trừ chặng xuất phát ngày khi đi ngoại thành như Củ Chi/Vũng Tàu).

---

## 4. Chi tiết 5 pha của thuật toán (Pseudocode)

### 4.1. Pha 1 — Lọc ứng viên & Ước lượng Ma trận di chuyển

1. Lọc tất cả di tích thỏa mãn `zone_path_matches(site.tour_meta.zone_path, req.zone_path)`:
   - Nếu khách chọn `"hcm"` → lấy toàn bộ 97 điểm (`hcm.core`, `hcm.suburban`, `hcm.binh_duong`, `hcm.vung_tau`, `hcm.con_dao`).
   - Nếu khách chọn `"hcm.vung_tau"` → chỉ lấy 35 điểm Vũng Tàu.
   - Nếu khách không chọn (`"auto"`): dùng `resolve_geo_zone(start_lat, start_lng)` để tự nhận vùng hiện tại của khách.
2. **Xử lý điểm đảo (`hcm.con_dao`):**
   - Nếu khách chọn trực tiếp `zone_path == "hcm.con_dao"` → giữ 4 điểm Côn Đảo.
   - Nếu khách chọn vùng cha `zone_path == "hcm"` mà không bật `allow_island_transfer = true` → tạm tách `hcm.con_dao` ra khỏi bể ứng viên đất liền và gắn gợi ý thông minh trong `warnings` (*"Côn Đảo là vùng đảo cần di chuyển bằng máy bay/tàu cao tốc — hãy chọn riêng vùng Côn Đảo để lập lịch trình chuyên biệt"*).
3. **Tính ma trận thời gian di chuyển nhanh (cho vòng lặp ILS):**
   - Khoảng cách ước lượng đường bộ: $d_{\text{road}}(i, j) = d_{\text{Haversine}}(i, j) \times \delta_{\text{detour}}$ ($\delta_{\text{detour}} = 1.32$).
   - Vận tốc trung bình thực tế trong đô thị & liên vùng:
     - `walking`: $4.5\text{ km/h}$ (phút = $d_{\text{road}} / 75$)
     - `motorbike`: $26\text{ km/h}$ nội thành, $42\text{ km/h}$ ngoại thành/liên vùng
     - `car`: $24\text{ km/h}$ nội thành, $50\text{ km/h}$ cao tốc/quốc lộ
     - `transit`: $18\text{ km/h}$ + $10\text{ phút}$ chờ tuyến

### 4.2. Pha 2 — Phân bổ vùng & Phân cụm theo $D$ ngày

Để lịch trình vừa tự nhiên vừa không chạy ngược xuôi giữa các quận/khu vực:

- **Trường hợp $D = 1$ ngày:**
  - Nếu khách chọn vùng cụ thể (VD `hcm.vung_tau`), dùng toàn bộ ứng viên vùng đó.
  - Nếu khách chọn vùng cha `hcm` cho chuyến đi **1 ngày**, ưu tiên vùng con chứa vị trí xuất phát `(start_lat, start_lng)` (thường là `hcm.core` nếu đang ở trung tâm TP.HCM), tránh đẩy khách đi tận Vũng Tàu 100 km trong lịch trình 1 ngày.
- **Trường hợp $D \ge 2$ ngày trên vùng cha `hcm`:**
  - Áp dụng **Zone Budget Allocation** theo thứ tự khoảng cách từ điểm xuất phát và mật độ điểm cao:
    - Ví dụ **2 ngày tại `hcm` (phương tiện ô tô/xe máy)**: Ngày 1 = `hcm.core` (Trung tâm di sản), Ngày 2 = `hcm.suburban` (Củ Chi / Cần Giờ) hoặc `hcm.binh_duong` / `hcm.vung_tau` tùy sở thích (`beach_island` → Vũng Tàu; `history` → Củ Chi; `spiritual`/`local_life` → Bình Dương).
    - Ví dụ **3 ngày tại `hcm`**: Ngày 1 = `hcm.core` (Cụm 1: Quận 1 – Quận 3), Ngày 2 = `hcm.core` (Cụm 2: Chợ Lớn Q.5 – Q.6 – Bình Thạnh – Thủ Đức) hoặc `hcm.binh_duong`, Ngày 3 = `hcm.vung_tau` (Biển & Di tích).
  - Với các ngày được giao cùng 1 vùng (ví dụ 2 ngày đều ở `hcm.core` hoặc 2 ngày ở `hcm.vung_tau`):
    - Dùng **Weighted K-Medoids (PAM)** theo tọa độ `(lat, lng)` trên tập Top-$M$ điểm điểm cao nhất ($M = \min(|V|, 12 \times K)$) để tách thành $K$ cụm địa lý gọn gàng không chồng chéo!

### 4.3. Pha 3 — Tối ưu từng ngày bằng Greedy Ratio Insertion + Iterated Local Search (ILS)

```python
def optimize_single_day(
    candidates: list[Site],
    day_anchor: tuple[float, float],
    day_start_min: int,
    day_end_min: int,
    max_stops: int,
    weather: str,
    transport_mode: str,
    must_include: set[str],
    ils_iterations: int = 30,
) -> DayRoute:
    # 1. Tạo nghiệm ban đầu bằng Greedy Insertion ưu tiên (DeltaScore / DeltaTime^0.7)
    route = greedy_construct(
        candidates, day_anchor, day_start_min, day_end_min,
        max_stops, weather, transport_mode, must_include
    )
    route = local_search(route, candidates, ...)
    best_route = route.clone()

    # 2. Vòng lặp Iterated Local Search (ILS) tránh cực trị địa phương
    for it in range(ils_iterations):
        # Shake: gỡ ngẫu nhiên 1-2 điểm không nằm trong must_include
        perturbed = shake_remove(route, k=1 if len(route) <= 3 else 2, keep=must_include)
        # Tái điền (Repair) từ các ứng viên còn lại theo điểm động
        repaired = greedy_fill(perturbed, candidates, ...)
        # Tối ưu cục bộ: 2-Opt -> Relocate -> Swap-1-1 với điểm ngoài tuyến
        improved = local_search(repaired, candidates, ...)

        if improved.objective_score > best_route.objective_score:
            best_route = improved.clone()
            route = improved
        elif improved.objective_score >= route.objective_score - 0.05:
            route = improved  # Chấp nhận nhẹ để thoát thung lũng

    return best_route
```

**4 toán tử Local Search chạy đến khi hội tụ (Local Optimum):**
1. **`2-Opt` (Nội ngày):** Thử đảo ngược mọi đoạn con `[a..b]` trong lịch trình; chấp nhận ngay nếu tổng thời gian di chuyển giảm hoặc điểm `best_time_slots` tăng mà vẫn hợp lệ toàn bộ `opening_windows`.
2. **`Relocate` (Dời vị trí):** Thử chuyển 1 điểm từ vị trí `p` sang vị trí `q` (ví dụ chuyển điểm `sunset` xuống cuối chiều, chuyển điểm `indoor` vào khung trưa `12:00–14:00`).
3. **`Swap-Out-In` (Thay thế ứng viên):** Thử đổi 1 điểm trong tuyến (không thuộc `must_include`) lấy 1 điểm ngoài tuyến chưa được dùng ở bất kỳ ngày nào nếu tổng hàm mục tiêu tăng.
4. **`Inter-Day Swap` (Liên ngày, áp dụng khi $D \ge 2$):** Sau khi tối ưu từng ngày, chạy 1 lượt quét hoán đổi giữa 2 ngày cùng vùng để cân bằng thời lượng và độ đa dạng.

### 4.4. Pha 4 — Chèn bữa ăn động (Dynamic Meal-Slot Insertion)

Sau khi đã có chuỗi điểm dừng tham quan $R_d = [s_1, s_2, \dots, s_m]$ của ngày $d$:

1. Xác định các khung bữa ăn cần chèn (tùy theo khung `[day_start_min, day_end_min]` và cờ `include_meals`):
   - **Bữa sáng (`breakfast`)**: `07:00 – 09:00` (nếu ngày bắt đầu $\le$ `08:30`, thời lượng ăn `35 phút`).
   - **Bữa trưa (`lunch`)**: `11:30 – 13:30` (bắt buộc nếu lịch trình kéo dài qua trưa, thời lượng ăn `55 phút`).
   - **Cà phê / Nghỉ chân (`cafe`)**: `14:30 – 16:30` (khuyến khích ở nhịp độ `relaxed` / `balanced`, thời lượng `35 phút`).
   - **Bữa tối (`dinner`)**: `18:00 – 20:30` (nếu ngày kết thúc $\ge$ `19:00`, thời lượng ăn `60 phút`).
2. Với mỗi khung bữa ăn $M$, tìm vị trí khe hở `(prev_stop, next_stop)` có thời điểm đi qua gần khung giờ $M$ nhất (đặc biệt ăn khớp hoàn hảo với khoảng nghỉ trưa `11:30 – 13:30` của các bảo tàng!).
3. Chấm điểm các quán ăn $r$ thuộc tập ứng viên có `M in r.meal_slots` và chưa dùng ở ngày trước:
   $$\text{MealScore}(r) = 0.45 \cdot \exp\!\left(-\frac{\text{Detour}(A, r, B)}{D_0}\right) + 0.35 \cdot \frac{r.\text{rating} - 3.5}{1.5} + 0.20 \cdot f_{\text{budget}}(r)$$
   Trong đó $\text{Detour}(A, r, B) = d(A, r) + d(r, B) - d(A, B)$ là quãng đường phải đi vòng thêm.
4. Chèn quán ăn có điểm cao nhất, cập nhật lại timeline các điểm phía sau (nếu điểm phía sau bị trễ quá giờ đóng cửa thì tự động dịch nhẹ hoặc đổi thứ tự 2 điểm kề nhau để vẫn 100% khả thi).

### 4.5. Pha 5 — Tinh chỉnh tuyến đường thực tế & Giải thích XAI

1. **Routing thực tế:** Gọi `routing_service.py` (OSRM / Mapbox với cache) cho từng cặp chặng liên tiếp trong ngày để lấy `polyline` thực tế và thời gian di chuyển chính xác theo đường phố.
2. **Giải thích minh bạch (Explainability):**
   - Cấp độ **từng ngày**: Tự động sinh tiêu đề chủ đề ngày (VD: *"Ngày 1: Di sản Trung tâm Sài Gòn · Kiến trúc & Bảo tàng"*, *"Ngày 2: Khám phá Biển & Di tích Bà Rịa – Vũng Tàu"*).
   - Cấp độ **từng điểm dừng**: Gắn mảng `reasons[]` rõ ràng, ví dụ:
     - `"Khớp sở thích Lịch sử · Kiến trúc"`
     - `"Không gian trong nhà — tránh nắng gắt khung 12:30"`
     - `"Khung giờ đẹp nhất (Hoàng hôn 17:00)"`
     - `"Chỉ cách điểm trước 450m (~6 phút đi bộ)"`
3. **Hỗ trợ Tương tác & Lập lại lịch trình tức thì (Interactive Re-Plan):**
   - Người dùng bấm **Khóa điểm** → đưa vào `must_include_site_ids` và giữ nguyên khi chạy lại.
   - Người dùng bấm **Bỏ điểm / Đổi điểm khác** → đưa vào `excluded_site_ids` và chạy lại ILS trong $< 50\text{ ms}$.
   - Người dùng đổi trạng thái **Trời đang mưa** → tự động ưu tiên các điểm `indoor` thay thế các điểm `outdoor` trong ngày.

---

## 5. Thiết kế API Contract & Kiến trúc Song song (Backend + Mobile)

### 5.1. Endpoint Backend đề xuất

- **Endpoint:** `POST /api/v1/ai/itinerary/plan`
- **Tương thích ngược:** Giữ nguyên `POST /api/v1/ai/tour-plan` (v1 walking tour) cho các màn hình cũ; thêm endpoint mới cho Multi-Day Context-Aware Itinerary.

#### Request Payload (`MultiDayItineraryRequest`)

```json
{
  "num_days": 2,
  "zone_path": "hcm",
  "start_lat": 10.7769,
  "start_lng": 106.6953,
  "transport_mode": "motorbike",
  "pace": "balanced",
  "preferred_tags": ["history", "architecture", "beach_island"],
  "day_start_time": "08:00",
  "day_end_time": "20:00",
  "budget_vnd": 600000,
  "include_meals": true,
  "weather_by_day": ["clear", "rain"],
  "exclude_visited": true,
  "allow_island_transfer": false,
  "must_include_site_ids": ["dinh-doc-lap"],
  "excluded_site_ids": [],
  "language": "vi"
}
```

#### Response Payload (`MultiDayItineraryResponse`)

```json
{
  "itinerary_id": "itin-20261201-a1b2c3",
  "zone_path": "hcm",
  "num_days": 2,
  "transport_mode": "motorbike",
  "pace": "balanced",
  "summary": {
    "total_sites": 10,
    "total_meals": 5,
    "total_distance_km": 118.4,
    "estimated_ticket_vnd": 140000,
    "estimated_food_vnd": 420000,
    "estimated_total_vnd": 560000,
    "solver_runtime_ms": 42.5,
    "algorithm": "context-aware-toptw-ils-v1"
  },
  "warnings": [
    "Côn Đảo (hcm.con_dao) là khu vực đảo nên không tự động ghép chung với lịch trình đất liền."
  ],
  "days": [
    {
      "day_index": 1,
      "theme_title": "Ngày 1: Trung tâm Sài Gòn · Di sản & Kiến trúc",
      "primary_zone_path": "hcm.core",
      "weather_condition": "clear",
      "total_distance_km": 8.6,
      "total_travel_minutes": 28,
      "total_visit_minutes": 285,
      "timeline": [
        {
          "order": 1,
          "item_type": "site",
          "site_id": "dinh-doc-lap",
          "title": "Dinh Độc Lập",
          "zone_path": "hcm.core",
          "space_type": "indoor",
          "arrival_time": "08:00",
          "departure_time": "09:15",
          "duration_minutes": 75,
          "travel_from_prev_minutes": 0,
          "travel_from_prev_meters": 0,
          "estimated_cost_vnd": 40000,
          "score": 0.94,
          "reasons": [
            "Điểm bạn đã ghim bắt buộc",
            "Di tích Quốc gia Đặc biệt · Khớp chủ đề Lịch sử, Kiến trúc",
            "Khung giờ sáng lý tưởng, mở cửa từ 08:00"
          ]
        },
        {
          "order": 2,
          "item_type": "meal",
          "meal_slot": "lunch",
          "restaurant_id": "res-q1-ngon",
          "title": "Quán Ăn Ngon Pasteur",
          "arrival_time": "11:45",
          "departure_time": "12:40",
          "duration_minutes": 55,
          "detour_meters": 220,
          "estimated_cost_vnd": 120000,
          "reasons": [
            "Phục vụ bữa trưa đúng khung 11:45",
            "Chỉ lệch tuyến 220m giữa 2 điểm di tích"
          ]
        }
      ]
    }
  ]
}
```

### 5.2. Kiến trúc Offline-First song song

| Tầng | File triển khai | Vai trò |
|---|---|---|
| **Backend Solver (Chính)** | `backend/app/services/itinerary_planner.py` | Chạy đầy đủ 5 pha TOPTW + ILS trên DB 97 di tích, kết hợp lịch sử check-in user và OSRM/Mapbox routing |
| **Backend Router & DTO** | `backend/app/routers/ai.py`, `backend/app/schemas/dto.py` | Expose `POST /api/v1/ai/itinerary/plan` & xác thực đầu vào |
| **Mobile Offline Fallback** | `mobile/src/services/itineraryPlanner.ts` | Triển khai đồng bộ thuật toán TOPTW + ILS bằng TypeScript trên `HERITAGE_SITES` (97 điểm) để chạy tức thì kể cả khi mất mạng hoặc Backend chưa bật |
| **Mobile UI Planner** | `mobile/src/screens/ItineraryPlannerScreen.tsx` (hoặc modal/tab trong `Explore`) | Chọn số ngày (1–5 ngày), vùng địa lý phân cấp, sở thích chip, nhịp độ, phương tiện; hiển thị Timeline theo từng ngày + Bản đồ vẽ tuyến đổi màu từng ngày + nút Khóa/Đổi điểm |

---

## 6. Tái lập lịch trình Động giữa hành trình & Ứng phó Biến động Thực tế (Dynamic Mid-Trip Re-Planning)

Trong thực tế du lịch tại TP. Hồ Chí Minh và vùng ven biển, kế hoạch đặt từ hôm trước thường xuyên gặp sai lệch so với điều kiện thực tế lúc khởi hành hoặc khi đang đi dở: **hôm đặt báo nắng nhưng hôm đi lại mưa**, **hôm đặt báo mưa nhưng hôm đi lại nắng đẹp**, **nắng nóng cực đoan**, **bão / gió giật**, **kẹt xe giờ cao điểm**, **ngập lụt / triều cường**, hoặc đơn giản là **người dùng đi dở lộ trình và đổi ý**.

Hệ thống tích hợp một **Disruption Detection & Partial Re-Planning Engine** hoạt động theo nguyên tắc **Human-in-the-Loop** (không tự ý ghi đè lộ trình sau lưng khách, mà chủ động đưa ra **Thẻ đề xuất điều chỉnh kèm so sánh Trước/Sau** để khách duyệt bằng 1 chạm).

### 6.1. Luồng phát hiện biến động & đề xuất tái lập (Live Re-Plan Pipeline)

```mermaid
flowchart TD
    L["Giám sát ngữ cảnh thực tế<br/>(GPS hiện tại + Open-Meteo Live + Traffic ETA + Cảnh báo Bão/Ngập + Thao tác user)"]
    C{"So sánh Planned Context<br/>vs Live Context<br/>(Disruption Score >= Ngưỡng?)"}
    OK["Giữ nguyên lộ trình hiện tại"]
    F["Đóng băng lịch sử (Frozen Prefix)<br/>Giữ nguyên điểm đã check-in V_done & điểm khóa Pinned"]
    R["Partial Horizon TOPTW + ILS<br/>Tối ưu lại phần dư từ (lat_now, lng_now, t_now)<br/>+ Hỗ trợ Cross-Day Swap (đẩy sang ngày khác)"]
    D["Sinh Thẻ Đề Xuất (Proposal Diff Card)<br/>Mức độ cảnh báo + So sánh Trước/Sau + Lý do XAI"]
    U{"Người dùng chọn"}
    A1["Áp dụng lộ trình mới"]
    A2["Đẩy điểm ngoài trời sang ngày mai"]
    A3["Bỏ qua · Giữ lịch cũ"]

    L --> C
    C -- "Không có biến động lớn" --> OK
    C -- "Phát hiện biến động / User đổi ý" --> F --> R --> D --> U
    U --> A1
    U --> A2
    U --> A3
```

### 6.2. Bảng ma trận 6 kịch bản biến động thực tế & chiến lược xử lý

| # | Kịch bản biến động (`trigger_type`) | Mức độ (`severity`) | Điều kiện kích hoạt (Detection Rule) | Chiến lược tái tối ưu thuật toán (Solver Action) |
|---|---|---|---|---|
| **1** | **Đặt không mưa → Hôm đi lại MƯA** (`weather_clear_to_rain`) | `warning` | Dự báo khi lập lịch là `clear/cloudy`, thực tế Open-Meteo báo mưa (`precipitation_prob >= 60%` hoặc `rain_mm >= 2.0`) | • Thay các điểm `outdoor` sắp tới bằng điểm `indoor` / `semi_indoor` gần vị trí hiện tại (bảo tàng, nhà thờ, dinh thự, chợ có mái che, quán cà phê).<br>• **Nếu là tour nhiều ngày** và ngày sau dự báo nắng: đề xuất **Cross-Day Swap** (đẩy điểm `outdoor` sang ngày nắng, kéo cụm `indoor` lên hôm nay!). |
| **2** | **Đặt báo mưa → Hôm đi lại NẮNG ĐẸP** (`weather_rain_to_clear`) | `opportunity` | Dự báo khi lập lịch là `rain`, thực tế trời tạnh ráo/nắng đẹp (`precipitation_prob <= 20%`, `temp <= 34°C`) | • Chủ động gửi gợi ý **“Trời đẹp bất ngờ — Mở khóa điểm ngoài trời!”**.<br>• Nâng trọng số `outdoor` (`f_weather = 1.0`) và đề xuất thay 1–2 điểm `indoor` dự phòng bằng các điểm biểu tượng ngoài trời / bãi biển / ngắm hoàng hôn (`sunset`) có điểm trải nghiệm cao hơn. |
| **3** | **Nắng nóng cực đoan** (`extreme_heat`) | `warning` | Nhiệt độ thực tế / cảm nhận `feels_like >= 37°C` hoặc chỉ số `UV >= 9` trong khung `10:30 – 15:30` | • Tự động dùng toán tử `Relocate` đẩy điểm `outdoor` ra đầu sáng (`< 10:00`) hoặc chiều muộn (`>= 16:00`).<br>• Lấp khung `11:00 – 15:00` bằng điểm `indoor` có máy lạnh + bữa trưa / cà phê nghỉ mát. |
| **4** | **Bão / Áp thấp / Thời tiết nguy hiểm** (`storm_alert`) | `critical` | Open-Meteo `weather_code ∈ {95, 96, 99}` (giông bão), sức gió `wind_kmh >= 45`, mưa lớn `>= 15 mm/h` hoặc cờ cảnh báo bão từ Admin/Hệ thống | • **Ràng buộc an toàn cứng (Hard Safety Guard):** Loại bỏ 100% điểm `outdoor`, `beach_island`, `nature_eco`, và tạm phong tỏa các điểm ven biển/đảo (`hcm.con_dao`, `hcm.vung_tau`, Cần Giờ).<br>• Trả về cảnh báo đỏ khẩn cấp, chỉ giữ/đề xuất các điểm `indoor` an toàn trong bán kính ngắn (`<= 3 km`) quanh điểm lưu trú hoặc đề xuất **Tạm hoãn hành trình**. |
| **5** | **Kẹt xe nặng** (`heavy_traffic`) | `warning` | Tỷ lệ ETA thực tế trên đường / thời gian thông thoáng $T_{\text{live}} / T_{\text{free}} \ge 1.8$, trễ tích lũy $\Delta t \ge 20\text{ phút}$ (từ **Mapbox Traffic / TomTom Traffic Incidents Realtime**) | • **Bảo vệ chống trễ domino (Domino Delay Protection):** Tính lại `arrival_time` toàn bộ các điểm dư. Nếu điểm nào bị lỡ giờ đóng cửa (`arrival + visit > close_time`), tự động chọn phương án tối ưu trong 3 hướng:<br>  1. Đổi thứ tự điểm sắp đóng cửa lên trước.<br>  2. Giảm nhẹ `15–20%` thời lượng tham quan để kịp khung.<br>  3. Thay bằng điểm tương đương **cùng cụm lân cận** (tránh băng qua tuyến đường đang kẹt). |
| **6** | **Ngập lụt / Triều cường** (`flood_alert`) | `critical` | Tự động kích hoạt từ **Open-Meteo mưa lớn + GloFAS lưu lượng sông + GDACS lũ + TomTom Flooding** (và Admin xác nhận) → sinh đa giác ngập `avoid_polygons` *(tuyệt đối không dùng báo cáo tự do từ người dùng để tránh tin giả)* | • **Né vùng ngập cứng (Flood Avoidance):** Loại toàn bộ di tích & quán ăn nằm trong đa giác ngập; cộng phạt $\tau_{\text{penalty}} = +\infty$ (hoặc tính đường vòng qua router) với mọi cạnh nối cắt qua vùng ngập.<br>• Chuyển cụm điểm sang khu vực địa hình cao hơn trong cùng `destination_id` (ví dụ dời cụm ven kênh/Q.7/Q.4/Thủ Đức thấp sang cụm trung tâm Q.1–Q.3 cao ráo). |
| **7** | **Người dùng đổi ý giữa hành trình** (`user_mid_trip_edit`) | `info` | User thao tác giữa chuyến đi: bỏ điểm tiếp theo, thêm điểm muốn ghé ngay, đổi phương tiện (VD đi bộ → gọi xe công nghệ), mệt muốn về sớm hơn, hoặc muốn ghé quán ăn/cà phê ngay lập tức | • Đóng băng toàn bộ các điểm đã hoàn thành (`completed_site_ids`), cập nhật điểm xuất phát mới là `(current_lat, current_lng)` và giờ bắt đầu mới là `current_time`, chạy lại Partial ILS trong $< 40\text{ ms}$. |

### 6.3. Mô hình toán học Tái tối ưu phần dư (Partial Horizon Re-Optimization)

Giả sử người dùng đang ở **ngày $d^*$**, thời điểm hiện tại là $t_{\text{now}}$, tọa độ hiện tại là $p_{\text{now}} = (\text{lat}_{\text{now}}, \text{lng}_{\text{now}})$:

1. **Tập đóng băng (Frozen Set):**
   - $V_{\text{done}}$: các điểm đã check-in hoặc đánh dấu hoàn thành ở các ngày $1 \dots d^*-1$ và phần đã qua của ngày $d^*$ → **giữ nguyên bất biến**, loại khỏi bể ứng viên để không bao giờ xếp trùng lại.
   - $V_{\text{pin}}$: các điểm trong phần chưa đi mà người dùng đã ghim khóa (`locked_site_ids`) → áp dụng hệ số ưu tiên bắt buộc $B_{\text{must}} = 2.5$ (chỉ được gỡ nếu rơi vào trường hợp **an toàn khẩn cấp `critical`** như bão/ngập nặng, kèm cảnh báo rõ ràng).
2. **Mục tiêu bảo toàn tính ổn định (Stability Regularization):**
   - Để tránh việc mới đổi nhẹ thời tiết mà lịch trình bị "xáo tung" hoàn toàn khiến người dùng hoang mang, hàm mục tiêu tái lập cộng thêm **thưởng giữ ổn định (Continuity Bonus)**:
     $$S_{\text{replan}}(i) = S_{\text{live}}(i, t, w_{\text{live}}, H) + \gamma_{\text{keep}} \cdot \mathbb{I}(i \in V_{\text{planned\_remaining}})$$
   - Với $\gamma_{\text{keep}} \approx 0.12$: điểm cũ trong kế hoạch chỉ bị thay thế khi điểm mới thực sự tốt hơn đáng kể (hoặc điểm cũ vi phạm an toàn / kẹt xe / mưa bão).
3. **Hoán đổi liên ngày thông minh (Cross-Day Weather Swap — dành cho tour $\ge 2$ ngày):**
   - Khi ngày $d^*$ đột ngột mưa (`rain`) trong khi ngày $d' > d^*$ dự báo nắng (`clear`):
     - So sánh điểm tổng của 2 phương án:
       - **Phương án 1 (Local Day Repair):** Giữ nguyên các ngày sau, chỉ đổi các điểm `outdoor` của ngày $d^*$ sang `indoor`.
       - **Phương án 2 (Cross-Day Swap):** Đổi toàn bộ (hoặc cụm điểm ngoài trời của) ngày $d^*$ sang ngày $d'$ và kéo cụm `indoor` của ngày $d'$ lên ngày $d^*$.
     - Trả cả 2 phương án trong `alternatives[]` để người dùng chọn theo ý thích!

### 6.4. API Contract Tái lập lịch trình (`POST /api/v1/ai/itinerary/replan`)

#### Request Payload (`ItineraryReplanRequest`)

```json
{
  "itinerary_id": "itin-20261201-a1b2c3",
  "current_day_index": 1,
  "current_time": "11:15",
  "current_lat": 10.7798,
  "current_lng": 106.6990,
  "completed_site_ids": ["dinh-doc-lap", "nha-tho-duc-ba"],
  "completed_meal_ids": [],
  "locked_site_ids": ["bao-tang-chung-tich-chien-tranh"],
  "dropped_site_ids": [],
  "force_add_site_ids": [],
  "updated_day_end_time": "19:30",
  "updated_transport_mode": "car",
  "planned_context": {
    "weather_by_day": ["clear", "clear"]
  },
  "live_context": {
    "weather_by_day": ["rain", "clear"],
    "precipitation_prob": 85,
    "wind_kmh": 22,
    "feels_like_c": 29,
    "traffic_delay_factor": 1.9,
    "avoid_polygons": [
      {
        "label": "Ngập cục bộ đường Nguyễn Hữu Cảnh",
        "hazard_type": "flood",
        "polygon": [
          [106.709, 10.785],
          [106.722, 10.785],
          [106.722, 10.796],
          [106.709, 10.796]
        ]
      }
    ],
    "flooded_site_ids": []
  },
  "original_plan": { "...": "snapshot các ngày còn lại" },
  "language": "vi"
}
```

#### Response Payload (`ItineraryReplanResponse`)

```json
{
  "should_notify_user": true,
  "severity": "warning",
  "triggers": [
    {
      "type": "weather_clear_to_rain",
      "title": "Trời chuyển mưa bất ngờ (xác suất 85%)",
      "detail": "Lịch đặt ban đầu là trời nắng. 2 điểm ngoài trời buổi chiều nên đổi sang không gian trong nhà hoặc đẩy sang Ngày 2."
    },
    {
      "type": "flood_alert",
      "title": "Né vùng ngập đường Nguyễn Hữu Cảnh",
      "detail": "Đã tự động né các điểm và tuyến đi qua khu vực đang ngập."
    },
    {
      "type": "heavy_traffic",
      "title": "Kẹt xe tăng +24 phút trên tuyến cũ",
      "detail": "Đã tối ưu lại cụm điểm gần Quận 1 – Quận 3 để tránh trễ giờ đóng cửa."
    }
  ],
  "diff_summary": {
    "kept_site_ids": ["bao-tang-chung-tich-chien-tranh"],
    "removed_site_ids": ["pho-di-bo-nguyen-hue", "ben-bach-dang"],
    "added_site_ids": ["bao-tang-my-thuat-tphcm", "buu-dien-trung-tam"],
    "moved_to_other_day_ids": ["ben-bach-dang"],
    "travel_time_saved_minutes": 26,
    "indoor_ratio_before": 0.33,
    "indoor_ratio_after": 1.0
  },
  "recommended_plan": { "...": "MultiDayItineraryResponse đã tối ưu lại phần dư" },
  "alternatives": [
    {
      "strategy_id": "cross_day_weather_swap",
      "label": "Đẩy 2 điểm ngoài trời sang Ngày 2 (dự báo nắng đẹp)",
      "plan": { "...": "MultiDayItineraryResponse phương án hoán đổi ngày" }
    }
  ]
}
```

---

## 7. Xử lý các tình huống biên (Edge Cases) & Tiêu chí đánh giá

### 7.1. Các tình huống biên bắt buộc xử lý

1. **Bảo tàng đóng cửa nghỉ trưa (`11:30 – 13:30`):** Thuật toán kiểm tra toàn bộ các khoảng trong `opening_windows`; nếu khách đến lúc `11:20` và cần `75 phút` tham quan (kết thúc `12:35 > 11:30`), hệ thống **không chèn** điểm đó vào `11:20` mà ưu tiên chèn **bữa trưa** trước rồi xếp bảo tàng vào `13:30`.
2. **Khu vực ít điểm hơn số ngày yêu cầu** (ví dụ chọn 4 ngày chỉ ở `hcm.con_dao` vốn có 4 điểm): Tự động điều chỉnh nhịp độ `relaxed`, không cố nhồi lặp điểm, và trả về ghi chú trong `warnings` gợi ý giảm số ngày hoặc mở rộng sang `hcm`.
3. **Điểm `must_include_site_ids` mâu thuẫn vùng (khách ghim 1 điểm ở Vũng Tàu khi đang chọn `hcm.core`):** Tự động mở rộng phạm vi ngày chứa điểm đó hoặc cảnh báo rõ cho người dùng biết thay vì lỗi 500.
4. **Không có quán ăn trong bán kính gần:** Fallback sang quán ăn có khoảng cách gần nhất thuộc cùng `zone_path` trong phạm vi $\le 3\text{ km}$ (hoặc ghi chú *"Tự do ăn trưa tại khu vực lân cận"*).
5. **Đi bộ đường dài (`walking`) trên vùng rộng (`hcm.binh_duong` / `hcm.vung_tau`):** Tự động giữ cụm điểm gọn trong bán kính đi bộ $\le 3.5\text{ km}$ hoặc gợi ý trong `warnings` nên chuyển phương tiện sang `motorbike` / `car`.
6. **Chống spam thông báo tái lập (Debounce & Cooldown):** Khi đang di chuyển giữa đường, chỉ bật thẻ gợi ý thay đổi khi mức cải thiện hoặc độ nghiêm trọng vượt ngưỡng (và giới hạn tối đa 1 lần gợi ý tự động / 20 phút trừ cảnh báo `critical` như bão/ngập lụt), tránh làm phiền người dùng khi thời tiết chỉ thay đổi nhẹ.
7. **Mâu thuẫn giữa điểm khóa `locked_site_ids` và cảnh báo bão/ngập `critical`:** Không im lặng xóa điểm khách đã khóa — giữ cờ cảnh báo đỏ *"Điểm bạn khóa đang trong vùng bão/ngập — khuyến nghị đổi sang điểm an toàn thay thế"* để khách chủ động xác nhận.

### 7.2. Tiêu chí kiểm thử & Đánh giá chất lượng (KPIs)

| Chỉ số đánh giá | Mục tiêu bắt buộc | Cách kiểm chứng tự động |
|---|---|---|
| **Tỷ lệ vi phạm ràng buộc cứng** (`opening_windows`, trùng điểm, lẫn đảo/đất liền, điểm trong vùng bão/ngập) | **0%** | Unit test chạy trên toàn bộ tổ hợp `num_days ∈ [1..5]`, mọi `zone_path`, mọi `transport_mode`, và các kịch bản `storm` / `flood` |
| **Thời gian giải (Plan & Re-plan Runtime)** | **< 100 ms** (lập mới) · **< 50 ms** (tái lập giữa đường) | Benchmark test trong `pytest` & `vitest` |
| **Thích ứng thời tiết 2 chiều (`clear→rain` & `rain→clear`)** | **≥ 75%** điểm là `indoor/semi_indoor` khi chuyển mưa; tự động đề xuất thêm điểm `outdoor` khi trời bất ngờ nắng đẹp | Test đối chứng 2 chiều giữa `planned_context` và `live_context` |
| **Bảo toàn lịch sử giữa hành trình** | **100%** điểm `completed_site_ids` được giữ nguyên & không bao giờ xếp lại | Assertion trên `POST /api/v1/ai/itinerary/replan` |
| **Độ đa dạng chủ đề (Diversity)** | Không quá 2 điểm cùng `category` liên tiếp khi còn ứng viên khác | Assertion kiểm tra chuỗi `category` trong timeline |
| **Chất lượng tuyến đường (Detour Reduction)** | Lộ trình sau `2-Opt + ILS` ngắn hơn hoặc có điểm tổng cao hơn Greedy thuần | A/B comparison test trong `test_itinerary_planner.py` |

---

## 8. Lộ trình triển khai tiếp theo

1. **Giai đoạn 1 — Backend Core Solver & Re-Plan Engine:** Xây dựng `backend/app/services/itinerary_planner.py` (đầy đủ 5 pha TOPTW + ILS + Dynamic Meal-Slot + Disruption Detector + Partial Re-Plan & Cross-Day Swap) và bộ test `backend/tests/test_itinerary_planner.py`.
2. **Giai đoạn 2 — Backend API Integration:** Thêm DTO vào `backend/app/schemas/dto.py` và 2 endpoint `POST /api/v1/ai/itinerary/plan` & `POST /api/v1/ai/itinerary/replan` vào `backend/app/routers/ai.py`, tích hợp cache routing OSRM/Mapbox và nguồn dữ liệu thời tiết live Open-Meteo.
3. **Giai đoạn 3 — Mobile Offline Engine & Live Disruption Watcher:** Xây dựng `mobile/src/services/itineraryPlanner.ts` (gọi Backend API trước, tự động fallback thuật toán cục bộ khi offline) + hook theo dõi sai lệch thời tiết/kẹt xe/ngập lụt theo thời gian thực kèm unit test `Vitest`.
4. **Giai đoạn 4 — Giao diện Lập & Điều chỉnh Lịch trình (UI/UX):** Xây dựng màn hình tạo lịch trình 1–5 ngày, thanh Timeline theo từng ngày (có đánh dấu điểm đã đi), bản đồ vẽ tuyến đổi màu từng ngày, và **Banner Đề xuất điều chỉnh thông minh (Before/After Diff)** với 1 chạm Áp dụng / Đẩy sang ngày mai / Giữ lịch cũ.
