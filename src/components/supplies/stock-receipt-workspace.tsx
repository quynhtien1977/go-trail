"use client";

import { filterGridClass } from "@/components/ui/filter-toolbar";
import Link from "next/link";
import { useSession } from "next-auth/react";
import { useState } from "react";
import { buttonOutline, Notice, SkeletonRows } from "@/components/accounts/ui-parts";
import { useLoad } from "@/components/accounts/use-load";
import { Pager, Pill, SelectField, TextAreaField } from "@/components/staff-ops/shared";
import { BackLink } from "@/components/ui/back-link";
import { Button } from "@/components/ui/button";
import { formatMoney } from "@/lib/admin-insights-ui";
import { AccountClientError, formatDate, formatDateTime, request } from "@/lib/customer-account-ui";
import { stockReceiptStatuses, type StockReceiptDetail, type StockReceiptList, type StockReceiptStatus } from "@/schemas/stock-receipt";
import { StockReceiptEditor } from "./stock-receipt-editor";
import type { SupplierDto } from "@/schemas/suppliers";
import { SupplierDialog } from "./supplier-dialog";

const endpoint = "/api/staff/supplies/receipts";
const labels = { Draft: "Nháp", Pending: "Chờ duyệt", Returned: "Cần bổ sung", Posted: "Đã nhập kho" } as const;
const colors = { Draft: "gray", Pending: "amber", Returned: "red", Posted: "green" } as const;
type ReceiptEditor = { receipt?: StockReceiptDetail };
type ReceiptRole = "Admin" | "HRMgr";

function SignInNotice() {
  return <Notice tone="danger" title="Phiên đăng nhập đã kết thúc"
    action={<Link className={buttonOutline} href="/staff/login?callbackUrl=/staff/supplies/receipts">Đăng nhập lại</Link>} />;
}

export function StockReceiptWorkspace({ initialSupplierId = "" }: { initialSupplierId?: string }) {
  const session = useSession();
  if (session.status === "loading") return <SkeletonRows />;
  const actor = session.data?.user;
  if (session.status !== "authenticated" || !actor) return <SignInNotice />;
  if (actor.role !== "Admin" && actor.role !== "HRMgr") return <Notice tone="danger" title="Bạn không có quyền xem phiếu nhập" />;
  return <ReceiptView key={`${actor.user_id}:${actor.auth_version}:${initialSupplierId}`} initialSupplierId={initialSupplierId} role={actor.role} />;
}

function ReceiptView({ role, initialSupplierId }: { role: ReceiptRole; initialSupplierId: string }) {
  const [source, setSource] = useState<"current" | "legacy">("current");
  const [status, setStatus] = useState<StockReceiptStatus | "">("");
  const [supplierId, setSupplierId] = useState(initialSupplierId);
  const [addingSupplier, setAddingSupplier] = useState(false);
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<number | null>(null);
  const [editor, setEditor] = useState<ReceiptEditor | null>(null);
  const [revoked, setRevoked] = useState(false);
  const [notice, setNotice] = useState("");

  function explain(error: unknown) {
    if (error instanceof AccountClientError) {
      if (error.status === 401) setRevoked(true);
      if (error.status === 409) return "Phiếu hoặc thông tin vật tư đã thay đổi. Kiểm tra lại đơn giá và chọn lại vật tư.";
      if (error.status === 422) return "Kiểm tra số lượng, đơn giá và thông tin phiếu.";
    }
    return error instanceof Error ? error.message : "Chưa thực hiện được thao tác.";
  }

  const query = new URLSearchParams({ source, page: String(page) });
  if (source === "current" && status) query.set("status", status);
  if (source === "current" && supplierId) query.set("supplier_id", supplierId);
  const suppliers = useLoad<SupplierDto[]>("suppliers", signal => request("/api/staff/supplies/suppliers", signal));
  const list = useLoad<StockReceiptList>(query.toString(), async signal => {
    try { return await request(`${endpoint}?${query}`, signal); }
    catch (error) { if (!signal.aborted) explain(error); throw error; }
  });
  const detail = useLoad<StockReceiptDetail | null>(String(selected), async signal => {
    if (selected === null) return null;
    try { return await request(`${endpoint}/${selected}`, signal); }
    catch (error) { if (!signal.aborted) explain(error); throw error; }
  });
  if (revoked) return <SignInNotice />;
  const records = list.state.phase === "ready" ? list.state.data : null;
  const current = detail.state.phase === "ready" ? detail.state.data : null;

  function refresh(row: StockReceiptDetail, message: string) {
    setNotice(message);
    setSelected(row.receipt_id);
    setEditor(null);
    list.reload();
    detail.reload();
  }

  return (
    <div className="space-y-4">
      <div className="space-y-4 print:hidden">
        <BackLink href="/staff/supplies">Về kho vật tư</BackLink>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-2xl font-bold">Phiếu nhập kho</h1>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" onClick={() => setAddingSupplier(true)}>Thêm nhà cung cấp</Button>
            {role === "HRMgr" && <Button type="button" variant="brand" onClick={() => setEditor({})}>Lập phiếu nhập</Button>}
          </div>
        </div>
        <p className="text-sm text-neutral-600">
          {role === "HRMgr"
            ? "Chọn vật tư, nhập số lượng rồi gửi Admin duyệt."
            : "Duyệt phiếu để ghi nhập kho và lập chứng từ."}
        </p>
        <div className={filterGridClass}>
          <SelectField id="receipt-source" label="Sổ phiếu" value={source} onChange={value => {
            setSource(value as typeof source); setPage(1); setSelected(null); setNotice("");
          }} options={[{ value: "current", label: "Phiếu nhập và chứng từ" }, { value: "legacy", label: "Nhập kho trước đây" }]} />
          {source === "current" && <SelectField id="receipt-status" label="Trạng thái" value={status}
            onChange={value => { setStatus(value as typeof status); setPage(1); setSelected(null); }}
            options={[{ value: "", label: "Tất cả" }, ...stockReceiptStatuses.map(value => ({ value, label: labels[value] }))]} />}
          {source === "current" && <SelectField id="receipt-supplier-filter" label="Nhà cung cấp" value={supplierId}
            onChange={value => { setSupplierId(value); setPage(1); setSelected(null); }}
            options={[{ value: "", label: "Tất cả nhà cung cấp" }, ...(suppliers.state.phase === "ready" ? suppliers.state.data : []).map(s => ({ value: String(s.supplier_id), label: s.name }))]} />}
        </div>
        {suppliers.state.phase === "error" && <Notice tone="danger" title="Không tải được nhà cung cấp"
          action={<Button type="button" variant="outline" onClick={suppliers.reload}>Thử lại</Button>} />}
        {notice && <p role="status" className="text-sm font-semibold text-green-800">{notice}</p>}
      </div>
      <div className={current ? "grid min-w-0 items-start gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)] print:block" : "min-w-0"}>
        <section aria-label="Danh sách phiếu nhập" className="min-w-0 rounded-[5px] border border-neutral-200 bg-white p-4 print:hidden">
          {list.state.phase === "loading" && <SkeletonRows />}
          {list.state.phase === "error" && <Notice tone="danger" title="Không tải được phiếu nhập"
            action={<Button type="button" variant="outline" onClick={list.reload}>Thử lại</Button>} />}
          {records && <>
            {records.page.items.length === 0 && <div className="space-y-3 text-sm text-neutral-600">
              <p>{records.source === "legacy" ? "Chưa có giao dịch nhập kho trước đây trong phạm vi của bạn."
                : status ? "Chưa có phiếu ở trạng thái đã chọn." : "Chưa có phiếu nhập nào."}</p>
              {records.source === "current" && !status && <Button type="button" variant="outline"
                onClick={() => { setSource("legacy"); setPage(1); setSelected(null); }}>Xem nhập kho trước đây</Button>}
            </div>}
            {records.source === "current" && <ul className="divide-y divide-neutral-200">
              {records.page.items.map(row => <li key={row.receipt_id}>
                <button type="button" aria-pressed={selected === row.receipt_id} onClick={() => setSelected(row.receipt_id)}
                  className="flex w-full cursor-pointer flex-wrap justify-between gap-2 rounded px-2 py-3 text-left hover:bg-neutral-50 aria-pressed:bg-green-50">
                  <span className="min-w-0">
                    <span className="block wrap-anywhere text-sm font-semibold">PN-{row.receipt_id}{row.supplier_name ? ` · ${row.supplier_name}` : ""}</span>
                    {row.invoice_number && <span className="block wrap-anywhere text-xs text-neutral-600">{row.invoice_number}{row.invoice_date ? ` · ${formatDate(row.invoice_date)}` : ""}</span>}
                    <span className="text-xs text-neutral-600">{row.author_name}</span>
                  </span>
                  <span className="space-y-1 text-right">
                    <Pill color={colors[row.status]}>{labels[row.status]}</Pill>
                    <span className="block text-xs font-semibold tabular-nums">{formatMoney(row.invoice_total)}</span>
                  </span>
                </button>
              </li>)}
            </ul>}
            {records.source === "legacy" && <ul className="divide-y divide-neutral-200">
              <li className="py-2 text-sm text-neutral-600">Giao dịch cũ có thể chưa lưu đơn giá nhập.</li>
              {records.page.items.map(row => <li key={row.txn_id} className="flex flex-wrap justify-between gap-2 py-3 text-sm">
                <span className="min-w-0"><strong>#{row.txn_id} · {row.item_name}</strong><br /><span className="text-xs text-neutral-600">{formatDateTime(row.created_at)}</span>
                  {row.note && <span className="block wrap-anywhere text-xs text-neutral-600">{row.note}</span>}</span>
                <span className="text-right">{row.quantity} {row.unit}<br /><span className="text-xs text-neutral-600">
                  {row.unit_cost === null ? "Chưa lưu giá nhập" : `Đơn giá ${formatMoney(row.unit_cost)} · Thành tiền ${formatMoney(BigInt(row.quantity) * BigInt(row.unit_cost))}`}
                </span></span>
              </li>)}
            </ul>}
            <Pager label="Phân trang phiếu nhập" {...records.page.pagination} onChange={setPage} disabled={false} />
          </>}
        </section>
        {selected !== null && detail.state.phase === "loading" && <SkeletonRows />}
        {selected !== null && detail.state.phase === "error" && <Notice tone="danger" title="Không tải được chi tiết phiếu"
          action={<Button type="button" variant="outline" onClick={detail.reload}>Thử lại</Button>} />}
        {current && <ReceiptDetail key={`${current.receipt_id}:${current.version}`} receipt={current} role={role} onError={explain}
          onEdit={() => setEditor({ receipt: current })} onChanged={refresh} />}
      </div>
      {editor && <StockReceiptEditor receipt={editor.receipt} onClose={() => setEditor(null)} onError={explain}
        onSaved={row => { setSource("current"); setStatus(""); setPage(1); refresh(row, "Đã lưu phiếu nhập."); }} />}
      {addingSupplier && <SupplierDialog onClose={() => setAddingSupplier(false)} onSaved={() => {
        setAddingSupplier(false); suppliers.reload(); setNotice("Đã thêm nhà cung cấp.");
      }} />}
    </div>
  );
}

function ReceiptDetail({ receipt, role, onError, onEdit, onChanged }: {
  receipt: StockReceiptDetail; role: ReceiptRole; onError: (error: unknown) => string;
  onEdit: () => void; onChanged: (row: StockReceiptDetail, message: string) => void;
}) {
  const [returning, setReturning] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const canEdit = role === "HRMgr" && (receipt.status === "Draft" || receipt.status === "Returned");
  const canReview = role === "Admin" && receipt.status === "Pending";

  async function move(action: "submit" | "approve" | "return") {
    if (busy) return;
    setError("");
    setBusy(true);
    try {
      const data = await request<StockReceiptDetail>(`${endpoint}/${receipt.receipt_id}`, undefined,
        { action, version: receipt.version, ...(action === "return" ? { reason } : {}) }, "POST");
      onChanged(data, { submit: "Đã gửi phiếu để Admin duyệt.", approve: "Đã ghi nhập kho và lập chứng từ.", return: "Đã trả phiếu về bổ sung." }[action]);
    } catch (cause) {
      setError(onError(cause));
    } finally { setBusy(false); }
  }

  return <article aria-label="Chi tiết phiếu nhập" className="min-w-0 space-y-4 rounded-[5px] border border-neutral-200 bg-white p-4 print:border-0 print:p-0">
    <header className="flex flex-wrap items-start justify-between gap-2">
      <div><h2 className="text-lg font-bold">Phiếu nhập kho PN-{receipt.receipt_id}</h2>
        <p className="text-sm text-neutral-600">Lập ngày {formatDate(receipt.created_at)}</p></div>
      <Pill color={colors[receipt.status]}>{labels[receipt.status]}</Pill>
    </header>
    <dl className="grid gap-3 text-sm sm:grid-cols-2">
      {[
        ["Nhà cung cấp", receipt.supplier_name], ["Mã số thuế", receipt.supplier_tax_id],
        ["Hóa đơn tham chiếu", receipt.invoice_number], ["Ngày hóa đơn", receipt.invoice_date ? formatDate(receipt.invoice_date) : null],
        ["Người lập", receipt.author_name], ["Người duyệt / trả", receipt.reviewer_name],
        ["Thời điểm nhập", receipt.posted_at ? formatDateTime(receipt.posted_at) : null], ["Ghi chú", receipt.note === "Giao dịch mua và thanh toán mô phỏng trên Supabase dev; giá tham khảo." ? null : receipt.note],
        ["Thời điểm ghi chi", receipt.simulated_paid_at ? formatDateTime(receipt.simulated_paid_at) : null],
      ].map(([label, value]) => value && <div key={label} className="min-w-0">
        <dt className="text-xs font-medium text-neutral-600">{label}</dt>
        <dd className="mt-0.5 wrap-anywhere font-semibold">{value}</dd>
      </div>)}
    </dl>
    {receipt.review_note && <Notice tone="info" title="Nội dung cần bổ sung">{receipt.review_note}</Notice>}
    <div className="rounded-[5px] border border-neutral-200">
      <table aria-label="Dòng vật tư nhập kho" className="w-full table-fixed wrap-anywhere text-xs sm:table-auto sm:text-sm [&_td]:p-1.5 [&_th]:p-1.5 sm:[&_td]:p-2.5 sm:[&_th]:p-2.5">
        <thead className="bg-neutral-50"><tr className="text-left">
          <th scope="col">Vật tư</th><th scope="col" className="text-right">Số lượng</th>
          <th scope="col" className="text-right">Đơn giá</th><th scope="col" className="text-right">Thành tiền</th>
        </tr></thead>
        <tbody className="divide-y divide-neutral-200">{receipt.lines.map(line => <tr key={line.item_id}>
          <th scope="row" className="text-left font-medium">{line.item_name}</th>
          <td className="text-right">{line.quantity} {line.unit}</td>
          <td className="text-right">{formatMoney(line.unit_cost)}</td>
          <td className="text-right">{formatMoney(BigInt(line.unit_cost) * BigInt(line.quantity))}</td>
        </tr>)}</tbody>
      </table>
      <dl className="space-y-2 border-t border-neutral-200 bg-neutral-50 p-2.5 text-sm">
        {receipt.adjustment !== "0" && <div className="flex flex-wrap justify-between gap-x-3">
          <dt>Điều chỉnh</dt><dd>{formatMoney(receipt.adjustment)}</dd>
        </div>}
        <div className="flex flex-wrap justify-between gap-x-3 font-bold">
          <dt>Tổng tiền</dt><dd>{formatMoney(receipt.invoice_total)}</dd>
        </div>
      </dl>
    </div>
    <div className="space-y-3 print:hidden">
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      {returning && <TextAreaField id="receipt-return-reason" label="Lý do trả phiếu" value={reason} onChange={setReason} maxLength={500} />}
      <div className="flex flex-wrap gap-2">
        {canEdit && <>
          <Button type="button" variant="outline" disabled={busy} onClick={onEdit}>Sửa phiếu</Button>
          <Button type="button" variant="brand" isLoading={busy} onClick={() => void move("submit")}>Gửi duyệt</Button>
        </>}
        {canReview && (returning ? <>
          <Button type="button" variant="outline" disabled={busy} onClick={() => setReturning(false)}>Quay lại</Button>
          <Button type="button" variant="brand" isLoading={busy} disabled={reason.trim().length < 3}
            onClick={() => void move("return")}>Gửi yêu cầu bổ sung</Button>
        </> : <>
          <Button type="button" variant="outline" disabled={busy} onClick={() => setReturning(true)}>Trả về bổ sung</Button>
          <Button type="button" variant="brand" isLoading={busy} onClick={() => void move("approve")}>Duyệt và ghi nhập kho</Button>
        </>)}
        {receipt.status === "Posted" && <Button type="button" variant="outline" onClick={() => window.print()}>In chứng từ</Button>}
      </div>
    </div>
  </article>;
}
