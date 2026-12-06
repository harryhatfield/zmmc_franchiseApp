import type { Role } from "@/db/schema/enums";

declare module "next-auth" {
  interface User {
    role: Role;
    farmId: string | null;
  }

  interface Session {
    user: {
      id: string;
      email: string;
      name?: string | null;
      role: Role;
      farmId: string | null;
      // TODO(phase 1b): twoFactorVerified: boolean, required for zmmc_admin and farm_owner.
    };
  }
}

declare module "@auth/core/adapters" {
  interface AdapterUser {
    role: Role;
    farmId: string | null;
  }
}
