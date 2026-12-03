import { z } from "zod";

// Limits shared by the browser and the server for spreadsheet import/export.
export const exportRowLimit = 5000;
export const importRowLimit = 1000;
export const importFileLimit = 5 * 1024 * 1024;
// Allow 1,000 full catalog rows, including individual image URLs up to 2048 characters.
export const importPayloadLimit = 3 * 1024 * 1024;
export const exportSelectionLimit = 500;

export const exportIds = z.array(z.number().int().min(1).max(2147483647)).min(1).max(exportSelectionLimit);
