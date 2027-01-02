// HTTP API that Roblox game servers call. Every /v1 route needs the X-FBL-Game-Key header.
import crypto from 'node:crypto';
import { mediaRoutes } from './media.js';
import express from 'express';
import { LinkError } from './linking.js';
import { LeagueError } from './league.js';
import { readGameReport } from './game-report.js';
import { readRestore } from './bot/restore-log.js';

function safeEqual(a, b) {
  const ab = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  return ab.length === bb.length && crypto.timingSafeEqual(ab, bb);
}

const STATUS_FOR = {
  bad_request: 400,
  unauthorized: 401,
  not_linked: 404,
  rate_limited: 429,
  server_error: 500,
  no_game: 404,
  no_team: 404,
  game_final: 409,
  forbidden: 403,
  no_offer: 404,
  offer_closed: 409,
  duplicate: 409,
  too_soon: 409,
  too_many: 409,
  no_player: 404,
  pick_taken: 409,
  season_changed: 409,
  on_team: 409,
  signups_closed: 409,
  locked: 409,
  own_team: 409,
  not_open: 409,
  not_your_turn: 409,
  no_league: 404,
  not_signed_up: 409,
  game_started: 409,
};

export function createApi({ linking, league, hub = null, draft = null, live = null, testPosts = null, analytics = null, play = null, gameApiKey, publicCorsOrigin = '*', resultsSeason = null, status = () => ({}), signupStatus = async () => null, onFinal = () => {}, onRestore = async () => false, media = null, featured = null, addLogoUrls = async (feed) => feed, logger = console }) {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '64kb' }));

  // signups: so whoever updates the server can wait while people are signing up. A database problem must not fail the health check.
  app.get('/health', async (_req, res) => {
    const open = await signupStatus().catch(() => null);
    res.json({ ok: true, service: 'fbl-league-server', ...status(), ...(open ? { signups: open } : {}) });
  });

  const v1 = express.Router();
  v1.use((req, res, next) => {
    const key = req.get('X-FBL-Game-Key');
    if (!key || !gameApiKey || !safeEqual(key, gameApiKey)) {
      return res.status(401).json({ error: 'unauthorized', message: 'Missing or wrong X-FBL-Game-Key.' });
    }
    next();
  });

  // Game server asks for a code for one player. Returns { status: 'linked', link } or { status: 'code', code, expiresAt, ttlSeconds }.
  v1.post('/link/code', async (req, res, next) => {
    try {
      const { robloxUserId, robloxUsername } = req.body ?? {};
      res.json(await linking.issueCode({ robloxUserId: String(robloxUserId ?? ''), robloxUsername }));
    } catch (err) {
      next(err);
    }
  });

  // Batch status check: GET /v1/link/status?ids=1,2,3 (up to 100 ids).
  v1.get('/link/status', async (req, res, next) => {
    try {
      const ids = String(req.query.ids ?? '').split(',').map((s) => s.trim()).filter(Boolean);
      res.json({ statuses: await linking.getStatuses(ids) });
    } catch (err) {
      next(err);
    }
  });

  // Single status check: GET /v1/link/status/123
  v1.get('/link/status/:robloxUserId', async (req, res, next) => {
    try {
      const link = await linking.getLinkByRoblox(req.params.robloxUserId);
      res.json(link ? { linked: true, discordUsername: link.discordUsername, linkType: link.linkType } : { linked: false });
    } catch (err) {
      next(err);
    }
  });

  // ---- Official games, sent by the arena server ----
  if (league) {
    // One finished game, whole, in the shape FBL's GameDirector already builds for its results sheet.
    // Safe to send twice: the same gameId replaces itself. Test games and scrimmages are answered but not saved.
    v1.post('/results', async (req, res, next) => {
      try {
        const report = readGameReport(req.body);
        if (report.skip) return res.json({ ok: true, saved: false, reason: report.skip });
        const season = resultsSeason ?? (await league.currentSeason()).number;
        const game = await league.ingestResult(report, { season, seasonName: report.seasonLabel ?? undefined, source: 'game' });
        await live?.linkResult(game.id, game).catch((err) => logger.error('[live] could not link the replay', err));
        res.json({ ok: true, saved: true, game });
        onFinal(game);
      } catch (err) {
        if (err.code === 'not_league_game') return res.json({ ok: true, saved: false, reason: err.message });
        next(err);
      }
    });
    v1.post('/games', async (req, res, next) => {
      try {
        res.json({ game: await league.startGame(req.body ?? {}) });
      } catch (err) {
        next(err);
      }
    });
    v1.post('/games/:id/live', async (req, res, next) => {
      try {
        res.json({ game: await league.updateLive(req.params.id, req.body ?? {}) });
      } catch (err) {
        next(err);
      }
    });
    v1.post('/games/:id/final', async (req, res, next) => {
      try {
        const game = await league.finishGame(req.params.id, req.body ?? {});
        res.json({ game });
        onFinal(game);
      } catch (err) {
        next(err);
      }
    });
  }

  // An official restored a saved game in the arena (contract in docs/GAME-SAVES.md). Only logged in Discord, never stored.
  v1.post('/restores', async (req, res, next) => {
    try {
      res.json({ ok: true, posted: await onRestore(readRestore(req.body)) });
    } catch (err) {
      next(err);
    }
  });

  // ---- Live coverage (contract in docs/LIVE-API.md) ----
  if (live) {
    v1.post('/live/:id', async (req, res, next) => {
      try {
        res.json(await live.ingest(req.params.id, req.body));
      } catch (err) {
        next(err);
      }
    });
  }

  // ---- Hub / Front Office place (contract in docs/HUB-API.md) ----
  if (hub) {
    v1.get('/hub', async (req, res, next) => {
      try {
        const user = String(req.query.user ?? '');
        if (user && !/^\d{1,20}$/.test(user)) return res.status(400).json({ error: 'bad_request', message: 'user must be a Roblox user ID.' });
        res.json({ ...(await hub.view(user, { staff: /^(1|true)$/i.test(String(req.query.staff ?? '')) })), ...(testPosts?.may(user) ? { testPanel: true } : {}), ...(analytics ? { analytics: true } : {}), ...(play && (await play.setup()).on ? { play: true } : {}) });
      } catch (err) {
        next(err);
      }
    });
    v1.post('/hub/action', async (req, res, next) => {
      try {
        const message = await hub.act(req.body ?? {});
        res.json({ ok: true, message });
      } catch (err) {
        next(err);
      }
    });
  }

  // ---- The hub's test panel: made-up posts to Discord, for the people in TEST_PANEL_USERS (contract in docs/HUB-API.md) ----
  if (testPosts) {
    const answer = (fn) => async (req, res, next) => {
      try {
        res.json(await fn(req));
      } catch (err) {
        next(err);
      }
    };
    v1.get('/test-posts', answer((req) => testPosts.view({ user: req.query.user })));
    v1.post('/test-posts', answer((req) => testPosts.send(req.body ?? {})));
    v1.post('/test-posts/delete', answer((req) => testPosts.clear(req.body ?? {})));
  }

  // ---- Pick'ems and fantasy (contract in docs/PLAY-API.md) ----
  if (play) {
    const answer = (fn) => async (req, res, next) => {
      try {
        res.json(await fn(req));
      } catch (err) {
        next(err);
      }
    };
    v1.get('/play', answer((req) => play.view(String(req.query.user ?? ''))));
    v1.get('/play/players', answer((req) => play.players(String(req.query.user ?? ''), String(req.query.stage ?? ''))));
    v1.post('/play/action', answer(async (req) => ({ ok: true, message: await play.act(req.body ?? {}) })));
  }

  // ---- Player pages, leaders and award races (contract in docs/STATS-API.md) ----
  if (hub?.stats) {
    const show = (fn) => async (req, res, next) => {
      try {
        res.json(await fn(req.query));
      } catch (err) {
        next(err);
      }
    };
    const one = (v) => (typeof v === 'string' ? v : undefined);
    v1.get('/stats/leaders', show((q) => hub.stats.leaders({ season: one(q.season), per: one(q.per), with: one(q.with) })));
    v1.get('/stats/races', show(() => hub.stats.races()));
    v1.get('/stats/players', show(() => hub.stats.players()));
    v1.get('/stats/player', show(async (q) => {
      const p = await hub.stats.player({ id: one(q.id), name: one(q.name) });
      return { ...p, rating: (await hub.stars?.ratingOf(p.id, p.name)) ?? null };
    }));
  }

  // ---- Advanced analytics, for the hub (contract in docs/ANALYTICS-API.md). The arena never asks for these. ----
  if (analytics) {
    const show = (fn) => async (req, res, next) => {
      try {
        res.json(await fn(Object.fromEntries(Object.entries(req.query).filter(([, v]) => typeof v === 'string'))));
      } catch (err) {
        next(err);
      }
    };
    for (const k of ['players', 'player', 'combos', 'matchup']) v1.get(`/analytics/${k}`, show((q) => analytics[k](q)));
  }

  // ---- Arenas and team facilities (contract in docs/VENUES-API.md) ----
  if (hub?.venues) {
    const answer = (fn) => async (req, res, next) => {
      try {
        const user = String(req.body?.user ?? '');
        if (user && !/^[1-9]\d{0,19}$/.test(user)) throw new LeagueError('bad_request', 'user must be a Roblox user ID.');
        res.json(await fn(req.body ?? {}, user));
      } catch (err) {
        next(err);
      }
    };
    v1.post('/venues/beat', answer((b) => hub.venues.beat(b)));
    v1.post('/venues/claim', answer((b, user) => hub.venues.claim({ psid: b.psid, user })));
    v1.post('/venues/enter', answer((b, user) => {
      if (!user) throw new LeagueError('bad_request', 'Missing user.');
      return hub.venues.enter({ user, team: b.teamId, staff: b.staff === true, place: b.place });
    }));
  }

  // ---- Scheduled games in the arena (contract in docs/ARENA-API.md) ----
  if (hub?.arenaGames) {
    const answer = (fn) => async (req, res, next) => {
      try {
        res.json(await fn(req.body ?? {}));
      } catch (err) {
        next(err);
      }
    };
    v1.post('/arena/games', answer(() => hub.arenaGames.list()));
    v1.post('/arena/game', answer((b) => hub.arenaGames.game(b.gameId)));
    v1.post('/arena/enter', answer((b) => hub.arenaGames.enter({ gameId: b.gameId, place: b.place, staff: b.staff === true })));
    v1.post('/arena/claim', answer((b) => hub.arenaGames.claim({ psid: b.psid })));
    v1.post('/arena/time', answer((b) => hub.arenaGames.time({ ...b, staff: b.staff === true })));
  }

  // ---- Draft hall (contract in docs/DRAFT-API.md) ----
  if (draft) {
    const route = (fn) => async (req, res, next) => {
      try {
        res.json(await fn(req));
      } catch (err) {
        next(err);
      }
    };
    v1.get('/draft', route(() => draft.view()));
    v1.get('/draft/profile', route((req) => draft.profile({ id: req.query.id && String(req.query.id), name: req.query.name && String(req.query.name) })));
    v1.post('/draft/pick', route(async (req) => ({ ok: true, ...(await draft.pick(req.body ?? {})) })));
    v1.post('/draft/position', route(async (req) => ({ ok: true, ...(await draft.setPosition(req.body ?? {})) })));
    v1.post('/draft/undo', route(async (req) => ({ ok: true, ...(await draft.undo(req.body ?? {})) })));
  }

  app.use('/v1', v1);

  // ---- Public, read-only feeds for the website (CORS on these routes only) ----
  if (league) {
    const pub = express.Router();
    pub.use((req, res, next) => {
      res.set('Access-Control-Allow-Origin', publicCorsOrigin);
      res.set('Access-Control-Allow-Methods', 'GET, OPTIONS');
      res.set('Cache-Control', 'public, max-age=15');
      if (req.method === 'OPTIONS') return res.sendStatus(204);
      if (req.method !== 'GET') return res.status(405).json({ error: 'read_only' });
      next();
    });
    pub.get('/league', async (_req, res, next) => {
      try {
        res.json(await addLogoUrls(await league.publicLeague()));
      } catch (err) {
        next(err);
      }
    });
    pub.get('/live', async (_req, res, next) => {
      try {
        const feed = await league.publicLive();
        feed.featured = (await featured?.view().catch((err) => void logger.warn(`[api] game of the week: ${err.message}`))) ?? null;
        res.json(live ? await live.decorate(feed) : feed);
      } catch (err) {
        next(err);
      }
    });
    if (play) {
      pub.get('/play', async (_req, res, next) => {
        try {
          res.json(await play.publicView());
        } catch (err) {
          next(err);
        }
      });
    }
    // ---- Advanced analytics (contract in docs/ANALYTICS-API.md). The arena never reads these. ----
    if (analytics) {
      const show = (fn) => async (req, res, next) => {
        try {
          res.set('Cache-Control', 'public, max-age=60');
          const q = Object.fromEntries(Object.entries(req.query).filter(([, v]) => typeof v === 'string'));
          res.json(await fn(q));
        } catch (err) {
          next(err);
        }
      };
      pub.get('/analytics/players', show((q) => analytics.players(q)));
      pub.get('/analytics/player', show((q) => analytics.player(q)));
      pub.get('/analytics/combos', show((q) => analytics.combos(q)));
      pub.get('/analytics/matchup', show((q) => analytics.matchup(q)));
      pub.get('/analytics/hardest', show(({ season }) => analytics.hardest({ season })));
    }
    if (hub?.board) {
      pub.get('/board', async (_req, res, next) => {
        try {
          res.set('Cache-Control', 'public, max-age=5');
          res.json(await hub.board());
        } catch (err) {
          next(err);
        }
      });
    }
    if (live) {
      pub.get('/games/:id/stream', live.stream);
      pub.get('/games/:id/replay', (req, res, next) => live.replay(req, res).catch(next));
    }
    app.use('/public', pub);
  }

  // Post-game graphics previews (src/media.js).
  if (media) mediaRoutes(app, media, logger, featured);

  app.use((_req, res) => res.status(404).json({ error: 'not_found' }));

  // eslint-disable-next-line no-unused-vars
  app.use((err, _req, res, _next) => {
    if (err instanceof LinkError || err instanceof LeagueError) {
      return res.status(STATUS_FOR[err.code] ?? 400).json({ error: err.code, message: err.message });
    }
    if (err?.type === 'entity.parse.failed') {
      return res.status(400).json({ error: 'bad_request', message: 'Body must be JSON.' });
    }
    logger.error('[api] unexpected error', err);
    res.status(500).json({ error: 'server_error', message: 'Something went wrong on the league server.' });
  });

  return app;
}
