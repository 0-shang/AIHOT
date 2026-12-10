import { rocketsPipeline } from "../nba/pipeline.ts";
import { fetchTankathonDraftSim, fetchTankathonProspectDetail } from "../nba/tankathon.ts";
import type { DraftSimData, GameBreakdownData, GameItem, PlayerStatsData, ProspectDetailData, StandingsData } from "../nba/types.ts";

export async function loadRocketsSchedule(): Promise<GameItem[]> {
  return await rocketsPipeline.getSchedule();
}

export async function loadRocketsGameBreakdown(gameId: string): Promise<GameBreakdownData | null> {
  return await rocketsPipeline.getGameBreakdown(gameId);
}

export async function loadRocketsPlayers(): Promise<PlayerStatsData[]> {
  return await rocketsPipeline.getPlayers();
}

export async function loadRocketsPlayerDetail(playerId: string): Promise<PlayerStatsData | null> {
  return await rocketsPipeline.getPlayerById(playerId);
}

export async function loadRocketsStandings(): Promise<StandingsData> {
  return await rocketsPipeline.getStandings();
}

export async function triggerRocketsSync(): Promise<{ success: boolean; scheduleCount: number; standingsUpdated: boolean }> {
  return await rocketsPipeline.sync();
}

export async function loadRocketsDraftSim(): Promise<DraftSimData> {
  return await fetchTankathonDraftSim();
}

export async function loadRocketsProspectDetail(slug: string): Promise<ProspectDetailData | null> {
  return await fetchTankathonProspectDetail(slug);
}
