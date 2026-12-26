export function formatMoneyShort(value: number) {
  const amount = Math.abs(Number(value) || 0);
  const sign = value < 0 ? "-" : "";
  if (amount >= 1_000_000) {
    const millions = amount / 1_000_000;
    const text = millions >= 10 ? millions.toFixed(1) : millions.toFixed(2);
    return `${sign}₦${text.replace(/\.0+$/, "").replace(/(\.\d)0$/, "$1")}M`;
  }
  if (amount >= 1000) {
    const thousands = amount / 1000;
    const text = thousands >= 100 ? String(Math.round(thousands)) : thousands.toFixed(1);
    return `${sign}₦${text.replace(/\.0$/, "")}K`;
  }
  return `${sign}₦${Math.round(amount)}`;
}
