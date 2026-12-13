"use client";
import { SafeReturnLoader } from "./safereturn-loader";
import {useFormStatus} from 'react-dom';
import type {ReactNode} from 'react';
export function CustomerSubmit({ur,children,secondary=false}:{ur:boolean;children:ReactNode;secondary?:boolean}) {
  const {pending}=useFormStatus();
  return <button className={secondary?'button secondary':'button'} disabled={pending} aria-busy={pending}>{pending?<SafeReturnLoader variant="inline" ur={ur}/>:children}</button>;
}
