import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, IsNull, Repository, type EntityManager } from 'typeorm';
import { MatchEvent } from '../matches/entities/match-event.entity.js';
import { Match } from '../matches/entities/match.entity.js';

/** A match with its robots loaded and its events (every event, or only the ones asked for) */
export interface MatchWithEvents {
    match: Match;
    events: MatchEvent[];
}

/** Read-only queries behind the public results (#22) */
@Injectable()
export class ResultsRepository {
    constructor(
        @InjectRepository(Match)
        private readonly matches: Repository<Match>,
    ) {}

    /**
     * The championship's matches that have a `closed` event, each with only that event: the list
     * needs nothing else, and a fight can have hundreds of `scored` events. Unordered.
     */
    async closedMatches(championshipId: string): Promise<MatchWithEvents[]> {
        return this.snapshot(async (manager) => {
            const closed = await manager
                .getRepository(MatchEvent)
                .createQueryBuilder('event')
                .innerJoin('event.match', 'match')
                .select('event.matchId', 'matchId')
                .where('event.type = :type', { type: 'closed' })
                .andWhere('match.championshipId = :championshipId', {
                    championshipId,
                })
                .getRawMany<{ matchId: string }>();
            return this.withEvents(
                manager,
                closed.map((row) => row.matchId),
                'closed',
            );
        });
    }

    /** One match with its events, or null when it does not exist */
    async match(id: string): Promise<MatchWithEvents | null> {
        const [found] = await this.snapshot((manager) =>
            this.withEvents(manager, [id]),
        );
        return found ?? null;
    }

    /**
     * Runs the reads on one snapshot. Closing a fight writes the match row and its `closed` event
     * in one transaction; reading them in two statements under READ COMMITTED could pair the
     * `closed` event with the match row from before the close (no winner, no draw).
     */
    private snapshot<T>(read: (manager: EntityManager) => Promise<T>) {
        return this.matches.manager.transaction('REPEATABLE READ', read);
    }

    /**
     * Matches and events in two queries, whatever the number of matches. Sequential: one
     * transaction runs one query at a time. Robots load even when soft-deleted, so a closed fight
     * keeps both names; the matches themselves still leave deleted ones out.
     */
    private async withEvents(
        manager: EntityManager,
        ids: string[],
        type?: MatchEvent['type'],
    ): Promise<MatchWithEvents[]> {
        if (ids.length === 0) return [];
        const matches = await manager.getRepository(Match).find({
            where: { id: In(ids), deletedAt: IsNull() },
            relations: { robotA: true, robotB: true },
            withDeleted: true,
        });
        const events = await manager.getRepository(MatchEvent).find({
            where: { matchId: In(ids), ...(type && { type }) },
        });
        return matches.map((match) => ({
            match,
            events: events.filter((event) => event.matchId === match.id),
        }));
    }
}
