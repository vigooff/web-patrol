import { redirect } from 'next/navigation';

export const dynamic = 'force-dynamic';

export default function RegisterLayout({ children }: { children: React.ReactNode }) {
  if (process.env.ALLOW_COMPANY_REGISTRATION !== 'true') redirect('/login');
  return children;
}
