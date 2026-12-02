import { randomUUID } from 'node:crypto';
import { apiError } from '../shared/error-codes.js';
import { NO_LIVE } from './live.service.js';
import { cleanPhoto, readPhoto } from './photo.service.js';

/**
 * The longest side of a stored logo. The diner's page shows it in a 112 px circle, so
 * 512 px stays sharp on any phone and is a small download.
 */
export const LOGO_MAX_PX = 512;

/**
 * The restaurant's logo (agreed 2026-12-02), shown at the top of the diner's page. The
 * upload is checked and re-made like a dish photo, then saved in the restaurant's own
 * folder. A replaced logo is left for the daily clean-up, which removes files nothing
 * uses after a day.
 */
export class LogoService {
  #repository;
  #storage;
  #live;

  constructor({ repository, storage, live = NO_LIVE }) {
    this.#repository = repository;
    this.#storage = storage;
    this.#live = live;
  }

  async upload({ actor, log }, body) {
    const original = readPhoto(body);
    const cleaned = await cleanPhoto(original, LOGO_MAX_PX);
    const path = `${actor.tenantId}/logo-${randomUUID()}.jpg`;
    log.info({ tenantId: actor.tenantId, uploadedBytes: original.length, storedBytes: cleaned.length }, 'Storing restaurant logo');
    const logoUrl = await this.#storage.upload(path, cleaned);
    await this.#save(actor.tenantId, logoUrl);
    log.success({ tenantId: actor.tenantId }, 'Restaurant logo saved');
    return { logoUrl };
  }

  /** Back to the restaurant's initials. */
  async remove({ actor, log }) {
    log.info({ tenantId: actor.tenantId }, 'Removing restaurant logo');
    await this.#save(actor.tenantId, null);
    log.success({ tenantId: actor.tenantId }, 'Restaurant logo removed');
    return { logoUrl: null };
  }

  async #save(tenantId, logoUrl) {
    if (!(await this.#repository.setLogo(tenantId, logoUrl))) throw apiError('tenant_not_found', 'This restaurant does not exist.');
    // Diners' pages, the portal and the counters fetch again and show the new logo.
    this.#live.tenantChanged(tenantId);
  }
}
