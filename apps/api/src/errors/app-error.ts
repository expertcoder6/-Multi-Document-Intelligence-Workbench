export interface ErrorDetail {
  readonly path: string;
  readonly message: string;
}

export class AppError extends Error {
  public constructor(
    public readonly statusCode: number,
    public readonly code: string,
    message: string,
    public readonly details?: readonly ErrorDetail[],
  ) {
    super(message);
    this.name = "AppError";
  }
}

export class FileRejectedError extends Error {
  public constructor(public readonly code: string, message: string) {
    super(message);
    this.name = "FileRejectedError";
  }
}

export class DocumentLimitError extends Error {
  public constructor() {
    super("The analysis has reached its document limit");
    this.name = "DocumentLimitError";
  }
}
