/** Errors that are safe to show a fleet owner verbatim. */

export class UserFacingError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UserFacingError";
  }
}

export class ForbiddenError extends UserFacingError {
  constructor(message = "Your role is read-only. Ask the business owner for write access.") {
    super(message);
    this.name = "ForbiddenError";
  }
}

export class NotFoundError extends UserFacingError {
  constructor(entity = "Record") {
    super(`${entity} not found.`);
    this.name = "NotFoundError";
  }
}

/** Turns database constraint failures into messages a non-developer can act on. */
export function toUserMessage(error: unknown): string {
  const err = error as { code?: string; message?: string; constraint?: string };
  if (err?.code === "23505") {
    if (err.constraint?.includes("registration_number")) {
      return "A vehicle with this registration number already exists in your fleet.";
    }
    return "This record already exists.";
  }
  if (err?.code === "23503") return "A linked record is missing or belongs to another organisation.";
  if (err?.code === "23514") return "One of the values failed a database check. Please review the numbers.";
  if (err?.code === "42501") return "Your role does not allow this change.";
  if (err instanceof Error) return err.message;
  return "Something went wrong. Please try again.";
}
