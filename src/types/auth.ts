export type UserRole = 'admin' | 'user';
export type UserStatus = 'pending' | 'approved' | 'rejected' | 'suspended';

export interface AuthUser {
  id: string;
  email: string;
  displayName: string;
  role: UserRole;
  status: UserStatus;
  allowSharedAiKeys: boolean;
  authMethod?: 'session' | 'api_token' | 'local_dev';
}

export interface AdminUserRecord {
  id: string;
  email: string;
  displayName: string;
  role: UserRole;
  status: UserStatus;
  allowSharedAiKeys: boolean;
  createdAt: string;
  approvedAt: string | null;
  lastLoginAt: string | null;
}

export interface BootstrapStatusResponse {
  needsAdminSetup: boolean;
  requiresSetupToken: boolean;
  registrationOpen: boolean;
  hasUsers: boolean;
}

export interface AuthMeResponse {
  user: AuthUser;
}

export interface LoginResponse {
  token: string;
  user: AuthUser;
}

export interface RegisterResponse {
  user: AdminUserRecord;
  message: string;
}

export interface ResetCodeResponse {
  ok: boolean;
  code: string;
  expiresAt: string;
}
