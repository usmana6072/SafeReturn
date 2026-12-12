import { usersRelay } from '../../../../lib/api/users-relay';
import { userDirectoryReadRelay } from '../../../../lib/api/user-directory-read-relay';
export const dynamic = 'force-dynamic';
export const GET = userDirectoryReadRelay;
export const POST = usersRelay;
