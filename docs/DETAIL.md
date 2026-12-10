# Lắng nghe Mạng xã hội & Báo chí

Plugin giúp đội ngũ truyền thông và lãnh đạo sử dụng **GenAI Platform** theo dõi báo chí Việt Nam và mạng xã hội theo thời gian thực, phát hiện sớm dấu hiệu khủng hoảng và xuất báo cáo báo chí lãnh đạo theo ngày đăng gốc.

## Tính năng chính

- **Thu thập đa nguồn chạy ngay:** Tích hợp sẵn RSS các đầu báo Việt Nam (VnExpress, Tuổi Trẻ, Thanh Niên, CafeF, VietnamPlus, Báo Kiên Giang) và Google News VN không cần khóa API; hỗ trợ mở rộng Apify (Facebook, TikTok, YouTube, Tin tức), SMCC.vn và SocialHeat.
- **Chống lẫn tin cũ & bài lan man (2 lớp):**
  - Chuẩn hóa ngày đăng gốc (`Asia/Ho_Chi_Minh`, `+07:00`), khử trùng URL và gom cụm sự kiện trong cửa sổ 48 giờ bằng thuật toán xác định.
  - Đóng gói sẵn 2 kỹ năng nghiệp vụ (`social-crisis-triage` và `daily-leadership-brief`) giúp AI lọc bài đúng trọng tâm Phú Quốc & APEC, nhận diện tin cũ đào lại và chấm thang khủng hoảng Cấp 0–3.
- **Báo cáo lãnh đạo chính xác & minh bạch chỉ số:** Mọi bảng thống kê theo ngày đăng gốc được tổng hợp trực tiếp bằng SQL. Khi đầu báo không công khai lượt đọc, báo cáo hiển thị rõ tương tác mạng xã hội kèm phân bổ hạng đầu báo (Tier 1/2/3) và nguồn số liệu, tuyệt đối không suy đoán.
- **Cảnh báo khủng hoảng đa kênh:** Ghi nhận ngay trong GenAI Platform và tùy chọn gửi ra Webhook (Slack, MS Teams, Zalo hoặc hệ thống nội bộ) với cơ chế chống gửi trùng.

## Hướng dẫn sử dụng nhanh

1. **Cấu hình khóa (tùy chọn):** Ngay trên trang chi tiết plugin này, nhập `APIFY_API_TOKEN` nếu muốn lấy thêm dữ liệu mạng xã hội, hoặc `CRISIS_WEBHOOK_URL` để bắn cảnh báo ra nhóm Marcom. Nếu chưa nhập, nguồn báo chí RSS & Google News vẫn hoạt động ngay.
2. **Tạo báo cáo báo chí theo ngày:** Mở phiên chat mới và nhập:
   > *"Tổng hợp báo chí về Phú Quốc và APEC trong 7 ngày qua để báo cáo lãnh đạo."*
3. **Kiểm tra khủng hoảng truyền thông:**
   > *"Kiểm tra hôm nay có dấu hiệu khủng hoảng truyền thông nào liên quan Phú Quốc hoặc APEC không?"*
4. **Quản lý từ khóa theo dõi:**
   > *"Xem danh sách watchlist hiện tại và thêm từ khóa mới cho sự kiện tháng tới."*
