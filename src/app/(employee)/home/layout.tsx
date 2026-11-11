import { BottomNav } from '@/components/layout/BottomNav';
import SosOutboxResumer from '@/components/providers/SosOutboxResumer';

export default function EmployeeLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen" style={{ background: 'var(--bg-app)' }}>
      <SosOutboxResumer />
      <main className="max-w-md mx-auto px-5 pt-8 pb-28">{children}</main>
      <BottomNav />
    </div>
  );
}