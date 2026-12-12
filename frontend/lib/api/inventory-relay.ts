import 'server-only';
import type { NextRequest } from 'next/server';
import { quarantineResponse } from './quarantine-response';

export async function inventoryRelay(_request: NextRequest) {
  return quarantineResponse();
}
