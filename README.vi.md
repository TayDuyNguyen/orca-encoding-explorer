# Encoding Explorer

**Đọc và tìm tiếng Nhật ngay trong Orca, từ tệp CSV đến dự án dùng nhiều encoding.**

Plugin tự nhận diện CP932, Shift-JIS, EUC-JP và Unicode từ dữ liệu của tệp. Bạn có thể tìm trong toàn
workspace, mở đúng dòng kết quả và kiểm tra trước khi lưu một bản UTF-8 mới. Trình xem giữ nguyên tệp gốc.

![Encoding Explorer hiển thị mã Python và kết quả tìm tiếng Nhật trong dữ liệu mẫu hiệu sách](images/cover.png)

- **Đọc và chuyển encoding.** Chọn trong 45 encoding, tô màu hơn 60 ngôn ngữ, xem Markdown, ảnh và dữ liệu hex.
- **Mở và tìm tệp.** Dùng thanh đường dẫn, Quick Open, lịch sử và mục yêu thích. Tìm nội dung với regex, bộ lọc đường dẫn và encoding.
- **Xem thay đổi Git.** Stage và commit, xem nhánh, lịch sử, Blame, Stash, xử lý conflict và xem trước Merge Request.
- **Hỏi AI theo ngữ cảnh.** Gửi đoạn code hoặc đường dẫn đã chọn và lưu prompt có biến để dùng lại.

## Cài đặt

Trong Orca, mở **Settings → Plugins → Add plugin → From a Git URL** và dán:

```text
https://github.com/TayDuyNguyen/orca-encoding-explorer.git
```

Kiểm tra quyền truy cập rồi mở **Encoding Explorer** từ thanh bên phải.

## Ảnh giao diện

Ảnh chụp trực tiếp trong Orca với dữ liệu hiệu sách giả lập, dùng Python và CSV.

| Tìm tiếng Nhật | Chuyển encoding |
| --- | --- |
| [![Tìm kiếm và mở đúng dòng trong CSV CP932](images/search.png)](images/search.png) | [![Xem trước chuyển CP932 sang UTF-8](images/convert.png)](images/convert.png) |
| **Git Stash** | **Trình xem Python và Blame** |
| [![Danh sách Stash và diff Python](images/stash.png)](images/stash.png) | [![Tô màu cú pháp Python và Blame theo dòng](images/reader.png)](images/reader.png) |

## Cách mở

Mở panel **Encoding Explorer** (biểu tượng 📄 trên thanh bên phải của Orca), sau đó:

Thanh điều hướng **Files**, **Search**, **Git** và **Prompts** dùng màu theo theme Orca. Thanh đường dẫn
luôn hiện. **Home** quay về workspace đang focus, còn **Prompts** mở thư viện prompt.

1. Panel mở theo **workspace đang focus trong Orca** và tự đổi theo. Muốn xem **thư mục bất kỳ trên máy**: bấm **📂** để chọn bằng hộp chọn thư mục của Windows, hoặc gõ/dán đường dẫn vào ô trên cùng rồi Enter (chấp nhận dấu ngoặc kép và link `file://`; dán đường dẫn một file thì mở luôn file đó). Nút `⌂` để quay lại theo workspace của Orca. Khi gõ sẽ hiện danh sách gợi ý thư mục/file bên trong (↑/↓, Enter hoặc Tab để chọn; chọn thư mục thì đi sâu tiếp, chọn file thì mở luôn).
2. File hiện dạng **cây thư mục** của thư mục ở ô đường dẫn (thư mục trước, bên phải là số file/dung lượng; bấm hoặc →/← để mở/đóng, ⊟ để thu gọn hết; quay lại từ file sẽ tự mở tới file đó). Gõ vào ô lọc để tìm theo tên file hoặc thư mục; các thư mục khớp hiện thành gợi ý, chọn một thư mục để chỉ xem file trong đó.
3. Bấm vào file để mở. Cây thư mục, kết quả tìm kiếm và file đang xem tự cập nhật khi dữ liệu trên đĩa thay đổi. Nút `← Files` hoặc `Alt+←` để quay lại danh sách. Bấm `↻` để đọc lại ngay.
4. **Lịch sử (chung toàn plugin):** thư mục đã mở là chip dưới ô đường dẫn, từ khoá đã dùng là chip dưới ô lọc; bấm để dùng lại, `×` xoá một mục, **Clear** xoá hết. Ô lọc trống thì **Recent files** của mọi thư mục hiện trên cùng (file ở thư mục khác sẽ tự chuyển sang thư mục đó). Hàng chip cuộn ngang khi hết chỗ. Bấm mũi tên ở **Recent files** để mở hoặc thu gọn. Plugin lưu cục bộ tối đa 10 thư mục, 10 từ khoá và 10 file.
5. Dùng **Find in file** (`Ctrl+F`) để tìm từ khóa trong tệp. Để đến dòng, dùng **Go to line** (`Ctrl+G`), nhập `120`, `120:5`, `-1` (dòng cuối) hoặc `+10` / `-10` (tính từ dòng đang chọn), rồi nhấn Enter.
6. **Quản lý file trong cây:** **chuột phải** vào file/thư mục: **New file… / New folder…** (tạo trong thư mục đó), **Copy name / Copy path / Copy relative path**, **Reveal in File Explorer**, **Rename…** (`F2`), **Duplicate** (tạo `tên copy.đuôi`), **Delete** (`Del`, hỏi xác nhận, chuyển vào **Thùng rác** nên khôi phục được). Chuột phải vào khoảng trống để thao tác ở thư mục gốc. `Shift+Alt+C` copy đường dẫn của dòng đang chọn.
7. **Hỏi AI:** bôi đen đoạn code (hoặc chỉ trỏ vào một dòng), **chuột phải → Ask AI…**, gõ câu hỏi, Enter. Câu hỏi kèm code (đã giải mã, kèm đường dẫn, số dòng, encoding) được gửi vào **chat Orca** bạn chọn (mặc định là chat của workspace đang mở, gửi bằng `orca agent send`; chat đang bận thì xếp hàng) hoặc agent AI trong terminal Orca, rồi Orca chuyển sang workspace/khung đó. Không bao giờ gõ vào terminal shell thường; không có chat nào thì Enter sẽ copy.
8. **Search** tìm nội dung đã giải mã trong workspace, gồm Shift-JIS và CP932. Có bộ lọc hoa thường,
   cả từ, regex, đường dẫn và encoding nhận diện. Bấm kết quả để nhảy tới dòng tương ứng.
   **Quick Open** (`Ctrl/Cmd+P` trong panel) tìm theo tên hoặc đường dẫn. Tìm nội dung trả tối đa 200
   kết quả, bỏ qua file nhị phân và file trên 2 MiB.
9. **Git** có **Changes**, **Branches**, **History**, **Stash** và **MR Preview**. Bấm tên nhánh để
   xem lịch sử commit, hoặc chọn commit hay stash để xem diff. **Discard all** yêu cầu xác nhận các
   thay đổi chưa stage và liệt kê tệp untracked sẽ bị xóa. Thay đổi đã stage và xung đột chưa xử lý
   được giữ lại. Bấm ngôi sao trong trình xem tệp để
   lưu file vào **Favorites**.

**Vì sao là panel mà không phải custom editor?** Orca 1.4.304 chỉ đưa raw bytes cho custom editor (`contentKind: "bytes"`) khi file bị coi là **nhị phân**; file `.frm` Shift-JIS bị coi là text và đọc theo UTF-8. Vì vậy panel dùng **worker** (Node) đọc raw bytes bằng `fs`.

| Mục | Giá trị |
|---|---|
| Loại file | **Mọi file** (tô màu riêng cho `.frm .bas .cls .ctl` · `.vbp .ini` · `.sql`, còn lại là Plain; file nhị phân vẫn hiện trong cây nhưng làm mờ kèm nhãn `binary`; mở ra thì ảnh hiện thành ảnh, file khác hiện dạng hex, nhưng không tìm kiếm hay chuyển mã được) |
| Encoding | **45 loại**, chia nhóm: Unicode (UTF-8, UTF-16 LE/BE, UTF-32 LE/BE) · Nhật (Shift-JIS strict, CP932, EUC-JP, ISO-2022-JP) · Trung (GBK, GB18030, Big5) · Hàn (EUC-KR) · Tây Âu, Trung Âu, Kirin, Hy Lạp, Thổ, Do Thái, Ả Rập, Thái, Việt (Windows-125x, ISO-8859-x, KOI8, Mac) · DOS (CP437, IBM866) · ISO-8859-1 strict, US-ASCII, x-user-defined. Tự nhận diện: Unicode và tiếng Nhật, không khớp loại nào thì **mặc định UTF-8**; loại khác chọn tay. Convert đề xuất đích **UTF-8** |
| Tô màu | **60+ ngôn ngữ** (Web, họ C, script, functional, legacy như COBOL/Fortran/Pascal/RPG/JCL, cấu hình, Markdown, Diff…), tự chọn theo đuôi hoặc tên file (`Dockerfile`, `Makefile`) |
| Đọc Markdown | File Markdown tối đa 1 MiB tự mở ở **Preview**. **Find in file** tìm và tô sáng văn bản đã hiển thị trong **Preview** hoặc nội dung Markdown gốc trong **Source**. **Go to line** mở dòng được chọn trong Source. Ảnh hiện dưới dạng văn bản thay thế. |
| Xem ảnh và file nhị phân | PNG, JPEG, GIF, WebP, BMP, ICO và AVIF mở ra thành ảnh (nhận diện theo nội dung byte, nên thiếu hoặc sai đuôi file vẫn xem được). Bấm vào ảnh để chuyển giữa vừa khung và kích thước thật; **Hex** để xem byte. Mọi file nhị phân khác mở dưới dạng hex dump (offset, byte, ASCII), mỗi lần 64 KiB, bấm **Show next** để xem tiếp. |
| Xoá nhiều mục | Chọn file hoặc thư mục bằng Ctrl/Cmd+click hoặc Shift+click. Nhấn `Del` hoặc chuột phải vào một mục đã chọn → **Delete selected items…**, rồi xác nhận chuyển vào Thùng rác. |
| Di chuyển file hoặc thư mục | Kéo mục đó thả vào thư mục đích hoặc dòng tiêu đề thư mục gốc trong cây. Bạn cũng có thể bấm chuột phải → **Move to Folder…**. Thư mục đích phải nằm trong vùng đang mở và cùng ổ đĩa. |
| Tham chiếu đường dẫn trong chat | Kéo file hoặc thư mục vào ô soạn chat để chèn đường dẫn ở những bản Orca nhận thả văn bản. Bạn cũng có thể chọn **Copy path** trong menu chuột phải rồi dán vào chat. |
| Quyền | `trusted-worker` + `workspace:read` (danh sách workspace và đường dẫn) + `storage:own` (lịch sử, cục bộ) + `agent:read`, `terminal:send` (Hỏi AI: liệt kê agent, gõ câu hỏi) + `workspace:write` (để chuyển sang khung agent hoặc mở file trong trình chỉnh sửa Orca). Không có network |
| Orca | `>= 1.4.291`, đã thử trên 1.4.304 |

## Bảo mật của worker (`worker/main.ts`)

- **Trình xem chỉ đọc.** Phần đọc chỉ dùng `readdir`, `stat`, `realpath`, `open('r')` và `read`, không truy cập mạng.
- **Thao tác file chạy từ menu hoặc phím tắt của cây**, theo luật chặt (`worker/files/file-ops.ts`, có test): thư mục cha phải nằm trong thư mục gốc; mục được trỏ bằng thư mục cha + tên của chính nó (symlink thì đổi tên/xoá chính link, không đụng file đích); không nhân bản trực tiếp symlink, tên phải là một đoạn hợp lệ (không `\ / : * ? " < > |`, không `..`, không tên dành riêng của Windows); **không bao giờ ghi đè** (tạo, đổi tên, nhân bản đều từ chối khi đích đã tồn tại); **xoá = chuyển vào Thùng rác** sau khi xác nhận, khôi phục được, không có xoá vĩnh viễn. Hiện chỉ hỗ trợ xoá trên Windows.
- **Chỉ 2 loại gốc.** Workspace local đang focus trong Orca (kiểm tra lại mỗi lần gọi, SSH bị từ chối), hoặc thư mục local do chính bạn gõ đường dẫn. Đường dẫn phải tuyệt đối. Sau đó panel chỉ gửi id, không gửi đường dẫn.
- **Từ chối:**
  - đường dẫn tuyệt đối, đường dẫn có `..`;
  - file lẻ là symlink trỏ ra ngoài workspace (thư mục liên kết symlink/junction thì vẫn mở xem được, kể cả khi đích nằm ngoài workspace, nhưng không tạo/sửa/xoá trong đó);
  - file lớn hơn 64 MiB.
- **Đọc theo khúc 512 KiB**, vì mỗi câu trả lời của worker tối đa 1 MiB.
- **Hiện tất cả như Explorer của Orca:** file/thư mục ẩn (`.env`, `.git`, `.claude`…) và `node_modules`, `vendor` đều có trong cây và mở được. Cây nạp từng thư mục khi bạn mở nên không giới hạn số file (tối đa 10.000 mục mỗi thư mục).
- **Source Control.** Bấm biểu tượng nhánh Git ở đầu cây thư mục. Chọn file để xem diff, dùng **+** hoặc **−** để stage hoặc unstage, nhập nội dung commit rồi bấm **Commit** và **Push**. **Stage all** và **Unstage all** áp dụng cho cả repo, kể cả khi Explorer đang mở một thư mục con. Dùng **Publish branch** để đặt upstream ở lần push đầu tiên.
- **Trạng thái Git (chỉ đọc).** Nếu thư mục nằm trong một repo git, worker chạy `git --no-optional-locks status --porcelain=v1 -z --ignored=matching -- .` (không qua shell, không đụng `.git/index`) mỗi 10 giây khi panel đang hiện. File thay đổi được tô màu như VS Code (M sửa, A thêm, R đổi tên, D xoá, U chưa track, C xung đột), thư mục chứa thay đổi có chấm màu, file bị ignore bị làm mờ, đầu cây hiện tên nhánh và số thay đổi. Không có git hoặc không phải repo thì cây giữ nguyên, không tô màu.
- **Ô lọc (tìm kiếm)** dùng chỉ mục bỏ qua `.git`, `node_modules`, `vendor`, `bower_components`, `__pycache__`, dừng ở 200.000 file.

## Cách nhận diện encoding (`viewer/encoding/encoding.ts`)

1. **BOM** (`EF BB BF`, `FF FE`, `FE FF`): độ tin cậy *certain*.
2. **UTF-16 không có BOM**: ≥ 30% byte ở vị trí lẻ (hoặc chẵn) bằng `00`.
3. **Chỉ toàn byte ≤ 0x7F**: hiển thị như ASCII/UTF-8.
4. **UTF-8 hợp lệ tuyệt đối** (chặn overlong và surrogate): UTF-8.
5. Còn lại thì cho chạy song song bộ quét **Shift-JIS** và **EUC-JP**:
   - Bên nào không có lỗi cấu trúc thì thắng.
   - Nếu cả hai đều hợp lệ, so điểm theo tỉ lệ hiragana, katakana và kanji. Khi hoà, chọn Shift-JIS vì đây là mặc định của các công cụ Windows cũ.
   - Trong nhánh Shift-JIS, nếu có ký tự chỉ CP932 mới có (lead byte `0x87`, `0xED–0xEE`, `0xF0–0xFC`, ví dụ `①` hay `髙`) thì báo **CP932**; nếu không thì báo **Shift-JIS**.

Khi chọn encoding thủ công:
- **CP932** giải mã đầy đủ các bảng mở rộng NEC/IBM.
- **Shift-JIS (strict)** thay các ký tự chỉ CP932 có bằng `�` và đếm vào ô "Invalid". Nhờ vậy có thể biết file có thật sự là Shift-JIS thuần hay không.

## Cách dùng

| Thao tác | Cách làm |
|---|---|
| Chỉnh sửa file đang xem | Bấm **Edit in Orca** (biểu tượng bút chì cạnh nút tải lại) để đưa tab chỉnh sửa lên trước trong cùng cửa sổ Orca. Markdown mở ở chế độ mã nguồn. File cần nằm trong một workspace cục bộ của Orca. |
| Hỏi AI về file hoặc thư mục | Chuột phải trong cây rồi chọn **Ask AI…**. Dùng Ctrl/Cmd+click, Shift+click hoặc **Add to selection** để hỏi về nhiều mục cùng lúc. Hộp thoại cho xem các đường dẫn sẽ gửi. |
| Dùng lại prompt | Trong **Ask AI**, mở **Choose a prompt…** để chọn mẫu hoặc prompt đã lưu. Bấm **Save prompt…** để đặt tên và lưu câu hỏi đang nhập. Chuột phải trong ô câu hỏi hoặc bấm Shift+F10 để chèn prompt tại con trỏ. Plugin lưu danh sách trên máy. Biểu tượng **Prompt library** dưới các nút thư mục cho phép thêm, sửa hoặc xóa prompt và bấm mũi tên để gửi. Thư viện chọn sẵn chat có hoạt động gần nhất trong workspace hiện tại. Dùng `<TÊN_BIẾN>` để thêm biến. Khi gửi hoặc sao chép, plugin yêu cầu điền các biến trước. Trong thư viện, **Send & next** gửi prompt và mở lại form trống để điền lượt tiếp theo. |
| Đổi encoding hiển thị | Dropdown **Encoding** (`Auto (…)` = encoding nhận diện được) |
| Đổi kiểu tô màu | Dropdown **Highlight** (60+ ngôn ngữ, chia nhóm) |
| Tìm kiếm | `Ctrl/Cmd+F` · `Enter` / `F3` tới kết quả sau · `Shift+Enter` / `Shift+F3` về kết quả trước<br>Nút `Aa` khớp hoa/thường, `W` khớp nguyên từ, `.*` dùng regex |
| Xem byte gốc của một dòng | Bấm vào **số dòng**: thanh dưới cùng hiện offset và hex (tối đa 512 byte) |

Thanh trạng thái hiển thị:
- encoding nhận diện được, kèm lý do và độ tin cậy;
- có BOM hay không, số ký tự chỉ CP932 có;
- encoding đang dùng để hiển thị;
- số dòng, kiểu xuống dòng (CRLF / LF / CR / Mixed) và dung lượng.

## Chuyển đổi toàn file (`viewer/encoding/convert.ts`)

Mở bằng nút **Convert…** trên thanh công cụ, hoặc `Ctrl/Cmd+Shift+E`.

| Mục | Nội dung |
|---|---|
| Từ | Encoding viewer đang hiển thị. Nếu chữ đang vỡ thì đổi ở menu Encoding trước |
| Sang | Mọi encoding trong menu, cộng UTF-8 BOM |
| Xuống dòng | Giữ nguyên · CRLF · LF |
| Xem trước | Số dòng, dung lượng trước và sau, **kiểm tra đọc lại** (giải mã bản mới phải ra đúng nội dung), báo nếu kết quả trùng từng byte với file gốc |
| Ký tự không chuyển được | Liệt kê từng ký tự kèm dòng, cột và mã `U+XXXX`; bấm vào thì nhảy tới dòng đó. Nút lưu bị khoá cho tới khi bạn tích "ghi thành `?`" |
| Cảnh báo IDE cũ | Báo khi chuyển `.frm/.bas/.cls/.vbp` sang encoding khác CP932/Shift-JIS, vì IDE Windows cũ thường chỉ đọc CP932 |
| Lưu | **Save as new file…** mở hộp thoại Save của Orca. File đang mở không bị đụng tới |

Mọi bộ mã hoá được dựng bằng cách đảo ngược bộ giải mã của trình duyệt (bảng 1 byte: 128 byte cao; CJK: mọi mã 2 byte; GB18030 thêm dải 4 byte; ISO-2022-JP dùng bảng JIS X 0208 và tự đổi katakana nửa độ rộng sang toàn độ rộng):
- Ưu tiên hàng IBM `0xFA–0xFC` như Windows làm.
- Có map các ký tự hay gặp khi nguồn là UTF-8: wave dash `〜` → `0x8160`, dấu trừ `−` → `0x817C`, ¢ £ ¬ ‖ —.


## Bảo đảm trình xem chỉ đọc và chỉ chạy local

- Viewer chỉ hiển thị bytes worker gửi lên, không có lệnh ghi ngược, nên file gốc giữ nguyên encoding và nội dung. Bản chuyển đổi chỉ được ghi qua `orca.files.saveAs`, ra file mới do bạn chọn sau khi bấm nút.
- Plugin không gọi mạng. Toàn bộ việc giải mã dùng `TextDecoder` của trình duyệt, không có thư viện ngoài.
- Văn bản nguồn và HTML thô trong Markdown được escape trước khi hiển thị (có test riêng).
- File thay đổi ngoài Orca thì bấm `↻` để đọc lại; encoding đã chọn thủ công được giữ nguyên.

## Phát triển

```sh
orca plugin test .        # encoding, chuyển đổi, Markdown, tìm kiếm, loại file, worker
orca plugin validate .
orca plugin check .
orca plugin dev load .    # cần --approve <fingerprint> do Orca in ra
orca plugin open local.encoding-explorer --panel encoding-explorer
```

Giới hạn hiện tại:
- Lưới hiển thị là danh sách ảo (chỉ dựng các dòng đang thấy). Vì vậy bôi đen để copy chỉ lấy được những dòng đang có trên DOM; muốn copy cả file thì dùng Source.
- Worker không đọc file lớn hơn 64 MiB.

Icon file và thư mục: [Material Icon Theme](https://github.com/material-extensions/vscode-material-icon-theme) (MIT); icon giao diện: [Lucide](https://lucide.dev) (ISC). Cả hai đóng gói sẵn trong plugin, không tải mạng khi chạy — xem [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
