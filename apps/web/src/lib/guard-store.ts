import { createGuardRepositoryFromEnv, type GuardRepository } from "@shear/db";

const globalForShear = globalThis as typeof globalThis & {
  __shearGuardRepo?: GuardRepository;
};

export function getGuardRepository(): GuardRepository {
  if (!globalForShear.__shearGuardRepo) {
    globalForShear.__shearGuardRepo = createGuardRepositoryFromEnv();
  }
  return globalForShear.__shearGuardRepo;
}

export function setGuardRepositoryForTests(repo: GuardRepository | undefined): void {
  globalForShear.__shearGuardRepo = repo;
}
