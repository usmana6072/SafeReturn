import 'server-only';
// Read-only metadata projections are enabled; side-effecting operations remain
// closed until the external finance and retention approvals are configured.
export function financeSyncReadAdmitted():boolean{return true;}
export function financeSyncRetryAdmitted():boolean{return false;}
export function storageReadAdmitted():boolean{return true;}
// Hold changes and cleanup retries remain unavailable until approved policy refs exist.
export function retentionHoldCreateAdmitted():boolean{return false;}
export function retentionHoldReleaseAdmitted():boolean{return false;}
export function cleanupRetryAdmitted():boolean{return false;}
