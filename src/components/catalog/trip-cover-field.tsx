"use client";

import { ImagePlus } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { tripCoverMaxBytes, tripCoverTypes } from "@/schemas/trip-cover";

export function TripCoverField({ id, file, currentUrl, disabled, onChange }: {
  id: string;
  file?: File;
  currentUrl?: string | null;
  disabled: boolean;
  onChange: (file?: File) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<string>();
  const validateFile = (file?: File) => file && (file.size > tripCoverMaxBytes
    ? "Chọn ảnh có dung lượng tối đa 3 MB."
    : !file.size || (file.type && !tripCoverTypes.includes(file.type)) ? "Chọn ảnh JPG, PNG hoặc WebP hợp lệ." : "");
  const error = validateFile(file);
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);
  const imageUrl = preview ?? currentUrl;

  function pickImage(file?: File) {
    const error = validateFile(file);
    input.current?.setCustomValidity(error || "");
    setPreview(file && !error ? URL.createObjectURL(file) : undefined);
    onChange(file);
  }

  return (
    <div className="space-y-2 border-t border-neutral-200 pt-4 text-sm">
      <label htmlFor={id} className="flex items-center gap-2 font-bold">
        <ImagePlus aria-hidden="true" className="size-4 text-forest-dark" /> Ảnh bìa
      </label>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
        {imageUrl && (
          // A local Blob URL is used before the file is uploaded.
          // eslint-disable-next-line @next/next/no-img-element
          <img src={imageUrl} alt="Xem trước ảnh bìa tuyến" className="aspect-video w-full rounded-[5px] border border-neutral-200 object-cover sm:w-36" />
        )}
        <div className="min-w-0 flex-1 space-y-1">
          <input ref={input} id={id} type="file" accept={tripCoverTypes.join(",")} disabled={disabled}
            aria-describedby={`${id}-help${error ? ` ${id}-error` : ""}`} aria-invalid={error ? true : undefined}
            onChange={event => pickImage(event.target.files?.[0])}
            className="min-h-11 w-full rounded-[5px] border border-neutral-400 text-sm file:me-3 file:min-h-11 file:border-0 file:bg-neutral-100 file:px-3 file:font-semibold disabled:opacity-50" />
          <p id={`${id}-help`} className="text-xs text-neutral-600">
            JPG, PNG hoặc WebP, tối đa 3 MB.{currentUrl ? " Chọn tệp mới để thay ảnh hiện tại." : ""}
          </p>
          {error && <p id={`${id}-error`} role="status" className="text-red-700">{error}</p>}
          {file && <button type="button" disabled={disabled} onClick={() => {
            if (input.current) input.current.value = "";
            pickImage();
            input.current?.focus();
          }} className="min-h-11 rounded-[5px] font-semibold text-forest-dark underline">Bỏ ảnh vừa chọn</button>}
        </div>
      </div>
    </div>
  );
}
