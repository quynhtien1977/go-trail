import "server-only";

export type ErrorCode = "INVALID_INPUT" | "UNAUTHENTICATED" | "FORBIDDEN" | "NOT_FOUND"
  | "REGISTRATION_UNAVAILABLE" | "RATE_LIMITED" | "ACCESS_CONFLICT" | "AUTH_UNAVAILABLE"
  | "RESOURCE_CONFLICT" | "VEHICLE_UNAVAILABLE" | "BOOKING_UNAVAILABLE" | "CRON_UNAVAILABLE"
  | "EXPORT_TOO_LARGE"
  | "TRIP_COVER_INVALID" | "TRIP_COVER_TOO_LARGE" | "TRIP_COVER_UNAVAILABLE"
  | "VOUCHER_INVALID" | "VOUCHER_SCOPE" | "VOUCHER_EXHAUSTED" | "VOUCHER_MINIMUM" | "VOUCHER_AMOUNT"
  | "FARE_CHANGED" | "FARE_UNPAYABLE"
  | "TICKET_NOT_FOUND" | "TICKET_NOT_VALID" | "TICKET_WRONG_DEPARTURE" | "CHECKIN_CLOSED" | "ALREADY_CHECKED_IN";

const messages: Record<ErrorCode, string> = {
  INVALID_INPUT: "Dữ liệu không hợp lệ.",
  UNAUTHENTICATED: "Vui lòng đăng nhập lại.",
  FORBIDDEN: "Bạn không có quyền thực hiện thao tác này.",
  NOT_FOUND: "Không tìm thấy dữ liệu.",
  REGISTRATION_UNAVAILABLE: "Không thể đăng ký bằng thông tin này.",
  RATE_LIMITED: "Bạn đã thử quá nhiều lần. Vui lòng thử lại sau.",
  ACCESS_CONFLICT: "Thay đổi này không phù hợp với tài khoản hoặc nhân sự hiện tại.",
  AUTH_UNAVAILABLE: "Dịch vụ đăng nhập tạm thời không khả dụng. Vui lòng thử lại sau.",
  RESOURCE_CONFLICT: "Dữ liệu bị trùng hoặc xung đột với trạng thái hiện tại.",
  VEHICLE_UNAVAILABLE: "Xe đang bảo dưỡng, ngừng hoạt động hoặc đã được phân công trong thời gian này.",
  BOOKING_UNAVAILABLE: "Dịch vụ đặt vé tạm thời không khả dụng. Vui lòng thử lại sau.",
  CRON_UNAVAILABLE: "Tác vụ nền tạm thời không khả dụng. Vui lòng thử lại sau.",
  EXPORT_TOO_LARGE: "Danh sách vượt quá 5.000 dòng. Hãy lọc bớt rồi xuất lại.",
  TRIP_COVER_INVALID: "Ảnh bìa phải là tệp JPG, PNG hoặc WebP hợp lệ.",
  TRIP_COVER_TOO_LARGE: "Ảnh bìa phải có dung lượng tối đa 3 MB.",
  TRIP_COVER_UNAVAILABLE: "Chưa tải được ảnh bìa. Vui lòng thử lại.",
  VOUCHER_INVALID: "Mã giảm giá không tồn tại, đang tạm dừng hoặc ngoài thời gian áp dụng.",
  VOUCHER_SCOPE: "Mã giảm giá không áp dụng cho tuyến đã chọn.",
  VOUCHER_EXHAUSTED: "Mã giảm giá đã hết lượt sử dụng.",
  VOUCHER_MINIMUM: "Đơn hàng chưa đạt giá trị tối thiểu của mã giảm giá.",
  VOUCHER_AMOUNT: "Mã giảm giá không hợp lệ với số tiền còn lại của đơn.",
  FARE_CHANGED: "Giá vé vừa thay đổi. Vui lòng xác nhận lại số tiền trước khi giữ ghế.",
  FARE_UNPAYABLE: "Tổng tiền hiện tại không thể thanh toán qua VietQR.",
  TICKET_NOT_FOUND: "Không tìm thấy vé với mã này.",
  TICKET_NOT_VALID: "Vé chưa được thanh toán hoặc đã bị hủy, không thể check-in.",
  TICKET_WRONG_DEPARTURE: "Vé này thuộc chuyến khác, không phải chuyến đang check-in.",
  CHECKIN_CLOSED: "Chuyến đã kết thúc, không thể check-in hoặc đánh dấu vắng.",
  ALREADY_CHECKED_IN: "Hành khách đã check-in, không thể đánh dấu vắng.",
};

export class AppError extends Error {
  constructor(public readonly code: ErrorCode, public readonly status: number, public readonly retryAfter?: number, public readonly details?: unknown) {
    super(messages[code]);
  }
}
