import { scrapeEmperor } from './emperor.mjs';
import { scrapeGalaxy } from './galaxy.mjs';
import { scrapeCGV } from './cgv.mjs';
import { scrapeBona } from './bona.mjs';
import { scrapeStudioCity } from './studiocity.mjs';
import { scrapePassion } from './passion.mjs';
import { scrapeMacauMovie } from './macaumovie.mjs';
import { scrapeHKMovie6 } from './hkmovie6.mjs';
import { scrapeCyberCTM } from './cyberctm.mjs';

export const SOURCES = [
  { id: 'galaxy', name: '銀河影院官網', run: scrapeGalaxy },
  { id: 'cgv', name: 'CGV 澳門官網', run: scrapeCGV },
  { id: 'studiocity', name: '新濠影滙官網', run: scrapeStudioCity },
  { id: 'emperor', name: '英皇戲院官網', run: scrapeEmperor },
  { id: 'bona', name: '博納影城官網', run: scrapeBona },
  { id: 'passion', name: '戀愛・電影館官網', run: scrapePassion },
  { id: 'macaumovie', name: 'MacauMovie 澳門即映', run: scrapeMacauMovie },
  { id: 'hkmovie6', name: 'HKMovie6 澳門場次', run: scrapeHKMovie6 },
  { id: 'cyberctm', name: 'CyberCTM 澳門電影', run: scrapeCyberCTM },
];
