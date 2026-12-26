import { ReceiptText, Scale, ShoppingCart, WifiOff } from "lucide-react";

const highlights = [
  { icon: ReceiptText, title: "WhatsApp Receipts", text: "Send professional receipts to customers through WhatsApp." },
  { icon: Scale, title: "Debt Ledger", text: "Keep track of customer debts and outstanding balances." },
  { icon: ShoppingCart, title: "Smart Inventory", text: "Monitor products and stock levels." },
  { icon: WifiOff, title: "Offline-ready POS", text: "Record sales and stock changes on your phone when the network drops." },
];

export default function AuthShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-white dark:bg-[#000000] lg:grid lg:grid-cols-2">
      <div className="flex items-center justify-center px-4 py-6">{children}</div>
      <aside className="hidden bg-[#635BFF] px-10 py-12 text-white lg:flex lg:flex-col lg:justify-between">
        <div>
          <p className="text-sm font-semibold uppercase tracking-wide text-white/80">Brinset</p>
          <h2 className="mt-4 text-3xl font-semibold leading-tight">Run your shop from your phone.</h2>
          <p className="mt-3 max-w-sm text-sm leading-6 text-white/80">Inventory, sales, receipts, and debts in one place.</p>
        </div>
        <div className="space-y-4">
          {highlights.map((item) => (
            <div key={item.title} className="flex items-start gap-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white/15">
                <item.icon className="h-4 w-4" />
              </span>
              <span>
                <span className="block text-sm font-semibold">{item.title}</span>
                <span className="mt-0.5 block text-sm text-white/75">{item.text}</span>
              </span>
            </div>
          ))}
        </div>
      </aside>
    </div>
  );
}
