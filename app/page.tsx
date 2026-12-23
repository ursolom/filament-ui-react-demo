import { redirect } from 'next/navigation';

/** The demo lives in the admin panel; `/` goes straight there. */
export default function Page() {
  redirect('/admin');
}
