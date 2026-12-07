import { appRequest } from './appApi.ts'
export type MfaUser={userId:string;name:string;email:string;role:string;team:string;status:string;mfaStatus:string}
export async function listMfaUsers(search='',cursor:string|null=null){const q=new URLSearchParams({limit:'10'});if(search)q.set('search',search);if(cursor)q.set('cursor',cursor);return await appRequest(`/app/admin/mfa/users?${q}`) as {users:MfaUser[];nextCursor:string|null}}
export async function createMfaOperation(targetUserId:string,reason:string,self=false){return await appRequest(self?'/app/mfa/self-change':'/app/admin/mfa/resets',{targetUserId,reason},'POST') as {operationId:string;expiresAt:number}}
export async function startStepUp(operationId:string,password:string){return await appRequest(`/app/mfa/operations/${operationId}/step-up/start`,{password},'POST') as {session:string;expiresAt:number}}
export async function completeStepUp(operationId:string,session:string,code:string){return await appRequest(`/app/mfa/operations/${operationId}/step-up/complete`,{session,code},'POST') as {approval:string;expiresAt:number}}
export async function executeReset(operationId:string,approval:string){return await appRequest(`/app/mfa/operations/${operationId}/execute`,{approval},'POST') as {status:string}}
export async function associateSelf(operationId:string,approval:string){return await appRequest(`/app/mfa/operations/${operationId}/self-associate`,{approval},'POST') as {sharedSecret:string;expiresAt:number}}
export async function verifySelf(operationId:string,code:string){return await appRequest(`/app/mfa/operations/${operationId}/self-verify`,{code},'POST') as {status:string}}
export async function completeMfaRecovery(){return await appRequest('/app/mfa/recovery/complete',{},'POST') as {status:string}}
