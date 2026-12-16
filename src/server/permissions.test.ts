import { describe, expect, it } from "vitest";
import {
  type Actor,
  canAccessAdminPanel,
  canAccessFarm,
  canAccessFarmDashboard,
  canEditLibrary,
  canEnterSeasonRecords,
  canInviteUser,
  canManageAllUsers,
  canManageFarmSettings,
  canManageFeeSettings,
  canManageNetworkSettings,
  canManageSeasons,
  canRaiseTicket,
  canViewFinancials,
  canViewLibrary,
  canViewSeason,
  canViewTicket,
  canWorkTicketQueue,
} from "./permissions";

const FARM_A = "00000000-0000-0000-0000-00000000000a";
const FARM_B = "00000000-0000-0000-0000-00000000000b";

const admin: Actor = { userId: "admin", role: "zmmc_admin", farmId: null };
const ops: Actor = { userId: "ops", role: "zmmc_ops", farmId: null };
const owner: Actor = { userId: "owner", role: "farm_owner", farmId: FARM_A };
const staff: Actor = { userId: "staff", role: "farm_staff", farmId: FARM_A };

const active = (farmId = FARM_A) => ({ farmId, status: "active" as const });
const closed = (farmId = FARM_A) => ({ farmId, status: "closed" as const });
const planning = (farmId = FARM_A) => ({ farmId, status: "planning" as const });

describe("zmmc_admin: everything, every farm, user management, fee settings", () => {
  it("accesses every farm", () => {
    expect(canAccessFarm(admin, FARM_A)).toBe(true);
    expect(canAccessFarm(admin, FARM_B)).toBe(true);
  });
  it("reaches the admin panel, not the farm dashboard", () => {
    expect(canAccessAdminPanel(admin)).toBe(true);
    expect(canAccessFarmDashboard(admin)).toBe(false);
  });
  it("manages fee settings and all users", () => {
    expect(canManageFeeSettings(admin)).toBe(true);
    expect(canManageAllUsers(admin)).toBe(true);
  });
  it("invites any role to any farm", () => {
    expect(canInviteUser(admin, { role: "zmmc_ops", farmId: null })).toBe(true);
    expect(canInviteUser(admin, { role: "farm_owner", farmId: FARM_B })).toBe(true);
  });
  it("sees financials for any farm", () => {
    expect(canViewFinancials(admin, FARM_B)).toBe(true);
  });
  it("sees closed seasons on any farm", () => {
    expect(canViewSeason(admin, closed(FARM_B))).toBe(true);
  });
  it("manages seasons and alters records on any farm", () => {
    expect(canManageSeasons(admin, FARM_B)).toBe(true);
    expect(canEnterSeasonRecords(admin, active(FARM_B))).toBe(true);
    expect(canEnterSeasonRecords(admin, planning(FARM_B))).toBe(true);
  });
  it("works the ticket queue and edits the library", () => {
    expect(canWorkTicketQueue(admin)).toBe(true);
    expect(canEditLibrary(admin)).toBe(true);
  });
});

describe("zmmc_ops: all farms' data and money, tickets, advice, no fee settings", () => {
  it("accesses every farm's operational data", () => {
    expect(canAccessFarm(ops, FARM_A)).toBe(true);
    expect(canAccessFarm(ops, FARM_B)).toBe(true);
    expect(canViewSeason(ops, closed(FARM_B))).toBe(true);
  });
  it("alters any farm's data: records and seasons", () => {
    expect(canEnterSeasonRecords(ops, active(FARM_A))).toBe(true);
    expect(canEnterSeasonRecords(ops, planning(FARM_B))).toBe(true);
    expect(canManageSeasons(ops, FARM_B)).toBe(true);
  });
  it("reaches the admin panel", () => {
    expect(canAccessAdminPanel(ops)).toBe(true);
    expect(canAccessFarmDashboard(ops)).toBe(false);
  });
  it("cannot manage fee settings", () => {
    expect(canManageFeeSettings(ops)).toBe(false);
  });
  it("cannot manage or invite users", () => {
    expect(canManageAllUsers(ops)).toBe(false);
    expect(canInviteUser(ops, { role: "farm_staff", farmId: FARM_A })).toBe(false);
  });
  it("sees financials, like admin", () => {
    expect(canViewFinancials(ops, FARM_A)).toBe(true);
  });
  it("works tickets and edits the library", () => {
    expect(canWorkTicketQueue(ops)).toBe(true);
    expect(canViewTicket(ops, { farmId: FARM_B })).toBe(true);
    expect(canEditLibrary(ops)).toBe(true);
  });
});

describe("farm_owner: own farm only, everything including prices and money", () => {
  it("accesses their own farm only", () => {
    expect(canAccessFarm(owner, FARM_A)).toBe(true);
    expect(canAccessFarm(owner, FARM_B)).toBe(false);
  });
  it("reaches the farm dashboard, not the admin panel", () => {
    expect(canAccessFarmDashboard(owner)).toBe(true);
    expect(canAccessAdminPanel(owner)).toBe(false);
  });
  it("sees financials for their own farm only", () => {
    expect(canViewFinancials(owner, FARM_A)).toBe(true);
    expect(canViewFinancials(owner, FARM_B)).toBe(false);
  });
  it("sees previous (closed) seasons of their own farm, read-only", () => {
    expect(canViewSeason(owner, closed())).toBe(true);
    expect(canEnterSeasonRecords(owner, closed())).toBe(false);
    expect(canViewSeason(owner, closed(FARM_B))).toBe(false);
  });
  it("enters records in planning and active seasons of their own farm", () => {
    expect(canEnterSeasonRecords(owner, active())).toBe(true);
    expect(canEnterSeasonRecords(owner, planning())).toBe(true);
    expect(canEnterSeasonRecords(owner, active(FARM_B))).toBe(false);
  });
  it("manages seasons on their own farm only", () => {
    expect(canManageSeasons(owner, FARM_A)).toBe(true);
    expect(canManageSeasons(owner, FARM_B)).toBe(false);
  });
  it("invites farm users to their own farm only", () => {
    expect(canInviteUser(owner, { role: "farm_staff", farmId: FARM_A })).toBe(true);
    expect(canInviteUser(owner, { role: "farm_staff", farmId: FARM_B })).toBe(false);
    expect(canInviteUser(owner, { role: "zmmc_admin", farmId: null })).toBe(false);
    expect(canInviteUser(owner, { role: "zmmc_ops", farmId: null })).toBe(false);
  });
  it("cannot manage fee settings, all users, the queue or the library", () => {
    expect(canManageFeeSettings(owner)).toBe(false);
    expect(canManageAllUsers(owner)).toBe(false);
    expect(canWorkTicketQueue(owner)).toBe(false);
    expect(canEditLibrary(owner)).toBe(false);
  });
  it("raises and views tickets for their own farm only", () => {
    expect(canRaiseTicket(owner, FARM_A)).toBe(true);
    expect(canRaiseTicket(owner, FARM_B)).toBe(false);
    expect(canViewTicket(owner, { farmId: FARM_A })).toBe(true);
    expect(canViewTicket(owner, { farmId: FARM_B })).toBe(false);
  });
});

describe("farm_staff: own farm only, current season, records, no money", () => {
  it("accesses their own farm only", () => {
    expect(canAccessFarm(staff, FARM_A)).toBe(true);
    expect(canAccessFarm(staff, FARM_B)).toBe(false);
    expect(canAccessFarmDashboard(staff)).toBe(true);
    expect(canAccessAdminPanel(staff)).toBe(false);
  });
  it("sees the current season only", () => {
    expect(canViewSeason(staff, active())).toBe(true);
    expect(canViewSeason(staff, closed())).toBe(false);
    expect(canViewSeason(staff, planning())).toBe(false);
  });
  it("enters records in the current season only", () => {
    expect(canEnterSeasonRecords(staff, active())).toBe(true);
    expect(canEnterSeasonRecords(staff, planning())).toBe(false);
    expect(canEnterSeasonRecords(staff, closed())).toBe(false);
    expect(canEnterSeasonRecords(staff, active(FARM_B))).toBe(false);
  });
  it("sees no prices, P&L, pipeline or invoices", () => {
    expect(canViewFinancials(staff, FARM_A)).toBe(false);
  });
  it("cannot manage seasons, invite users or change settings", () => {
    expect(canManageSeasons(staff, FARM_A)).toBe(false);
    expect(canInviteUser(staff, { role: "farm_staff", farmId: FARM_A })).toBe(false);
    expect(canManageFeeSettings(staff)).toBe(false);
    expect(canManageAllUsers(staff)).toBe(false);
  });
  it("raises tickets for their own farm", () => {
    expect(canRaiseTicket(staff, FARM_A)).toBe(true);
    expect(canRaiseTicket(staff, FARM_B)).toBe(false);
  });
});

describe("network settings (mortality alert threshold)", () => {
  it("only zmmc_admin can change them", () => {
    expect(canManageNetworkSettings(admin)).toBe(true);
    for (const actor of [ops, owner, staff]) expect(canManageNetworkSettings(actor)).toBe(false);
  });
});

describe("shared rules", () => {
  it("closed seasons are read-only for every role", () => {
    for (const actor of [admin, ops, owner, staff]) {
      expect(canEnterSeasonRecords(actor, closed())).toBe(false);
    }
  });
  it("ZMMC staff do not raise tickets (they work the queue)", () => {
    expect(canRaiseTicket(admin, FARM_A)).toBe(false);
    expect(canRaiseTicket(ops, FARM_A)).toBe(false);
  });
  it("a farm user with no farm reaches nothing", () => {
    const orphan: Actor = { userId: "x", role: "farm_owner", farmId: null };
    expect(canAccessFarm(orphan, FARM_A)).toBe(false);
    expect(canAccessFarmDashboard(orphan)).toBe(false);
  });
  it("everyone reads the library", () => {
    for (const actor of [admin, ops, owner, staff]) expect(canViewLibrary(actor)).toBe(true);
  });
});

describe("canManageFarmSettings", () => {
  it("lets ZMMC staff change any farm's settings", () => {
    expect(canManageFarmSettings(admin, FARM_B)).toBe(true);
    expect(canManageFarmSettings(ops, FARM_B)).toBe(true);
  });

  it("lets the owner change their own farm only", () => {
    expect(canManageFarmSettings(owner, FARM_A)).toBe(true);
    expect(canManageFarmSettings(owner, FARM_B)).toBe(false);
  });

  it("does not let staff change settings", () => {
    expect(canManageFarmSettings(staff, FARM_A)).toBe(false);
  });
});
