// An expected refusal (bad input, no access, already handled) with the HTTP
// status the route should answer — see actionError() in ./http.
export class PortalActionError extends Error {
  constructor(public status: 400 | 403 | 404 | 409, message: string) {
    super(message)
  }
}
