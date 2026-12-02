import { requestContext } from './context.js';

const MODULE = 'LogoController';

/** The restaurant's logo on the diner's page. */
export class LogoController {
  #logos;

  constructor({ logos }) { this.#logos = logos; }

  upload = async (request, response) => {
    const context = requestContext(request, MODULE, 'upload');
    context.log.info({ tenantId: request.actor.tenantId }, 'Restaurant logo received');
    response.json(await this.#logos.upload(context, request.body));
  };

  remove = async (request, response) => {
    const context = requestContext(request, MODULE, 'remove');
    context.log.info({ tenantId: request.actor.tenantId }, 'Restaurant logo removal requested');
    response.json(await this.#logos.remove(context));
  };
}
