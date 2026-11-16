export function errorHandler(error, req, res, next) {
  if (res.headersSent) return next(error);

  let statusCode = error.statusCode ?? error.status ?? 500;
  let message = error.message;

  if (error.name === "ValidationError" || error.name === "CastError") {
    statusCode = 400;
    message = error.name === "CastError" ? "Invalid identifier" : "Invalid request";
  } else if (error.type === "entity.parse.failed") {
    statusCode = 400;
    message = "Invalid JSON body";
  } else if (error.code === 11000) {
    statusCode = 409;
    message = "A record with these details already exists";
  } else if (error.error?.description) {
    // Razorpay (and similar gateways) return a helpful description nested here.
    statusCode = error.statusCode || 400;
    message = error.error.description;
  }

  if (statusCode === 500) {
    message = "Internal server error";
    console.error(error);
  }

  const response = { success: false, message };
  if (error.details) response.details = error.details;
  res.status(statusCode).json(response);
}
