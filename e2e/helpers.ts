import type { APIRequestContext } from '@playwright/test';

export async function resetTableUiState(
  request: APIRequestContext,
  schemaName: string,
  objectName: string,
): Promise<void> {
  const profilesRes = await request.get('/api/profiles');
  if (!profilesRes.ok()) return;
  const { profiles } = (await profilesRes.json()) as { profiles: Array<{ id: string }> };
  const connsRes = await request.get('/api/connections');
  if (!connsRes.ok()) return;
  const { connections } = (await connsRes.json()) as { connections: Array<{ id: string }> };
  const profileId = profiles[0]?.id;
  const connectionId = connections[0]?.id;
  if (!profileId || !connectionId) return;

  await request.put(`/api/profiles/${profileId}/table-state`, {
    data: {
      connectionId,
      schemaName,
      objectName,
      state: {
        sorting: [],
        columnFilters: [],
        columnVisibility: {},
        columnPinning: {},
        density: 'compact',
        pageSize: 25,
      },
    },
  });
}
