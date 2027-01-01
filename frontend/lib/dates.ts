/** A paper's date as the railway writes it: 2025-06-18 -> 18.06.2025, 2024-10 -> 10.2024. */
export const railDate = (iso: string) => iso.split("-").reverse().join(".");
