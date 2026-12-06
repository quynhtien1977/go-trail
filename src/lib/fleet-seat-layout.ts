import type { SeatInput } from "./staff-ops-client";

export function generateSeats(floors: number, rows: number, columns: number, rearSeats = columns): SeatInput[] {
  const seats: SeatInput[] = [];
  for (let floor = 1; floor <= floors; floor++) {
    const prefix = floor === 1 ? "A" : "B";
    let index = 0;
    for (let y = 0; y < rows; y++) {
      const width = y === rows - 1 ? rearSeats : columns;
      for (let x = 0; x < width; x++) {
        index++;
        seats.push({ seat_name: `${prefix}${String(index).padStart(2, "0")}`, floor_level: floor, x_position: x, y_position: y });
      }
    }
  }
  return seats;
}
