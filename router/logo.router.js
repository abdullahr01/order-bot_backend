import express from 'express';
import { photoBody } from '../middleware/photo-body.js';

/**
 * /portal/logo: the owner sets or removes the restaurant's logo. Like the menu, staff
 * can't, and it can't change from day 30 of non-payment or once the account is suspended.
 */
export class LogoRouter {
  #controller;
  #access;

  constructor({ controller, access }) {
    this.#controller = controller;
    this.#access = access;
  }

  build() {
    const router = express.Router();
    const c = this.#controller;
    const { requirePermission, requireSetupWritable } = this.#access;
    const edit = [requirePermission('menu.edit'), requireSetupWritable];

    router.put('/logo', ...edit, photoBody(), c.upload);
    router.delete('/logo', ...edit, c.remove);
    return router;
  }
}
