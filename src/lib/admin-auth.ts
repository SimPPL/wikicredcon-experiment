import { EXPERIMENT } from '@/lib/constants';

// Listing, deleting and recomputing stored rows need
// the facilitator password in an x-admin-key header. Set ADMIN_KEY in Vercel;
// until then the /admin password is accepted.
export function isAdmin(request: Request): boolean {
  const key = process.env.ADMIN_KEY || EXPERIMENT.ADMIN_PASSWORD;
  return request.headers.get('x-admin-key') === key;
}
