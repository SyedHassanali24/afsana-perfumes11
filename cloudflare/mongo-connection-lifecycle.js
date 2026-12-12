// Keep MongoDB TCP sockets scoped to active Durable Object work.
// Open outbound sockets prevent a Durable Object from hibernating on the Free plan.
export class MongoConnectionLifecycle {
  constructor({ closeConnection, onCloseError = () => {} } = {}) {
    if (typeof closeConnection !== "function") {
      throw new TypeError("closeConnection must be a function");
    }
    this.closeConnection = closeConnection;
    this.onCloseError = onCloseError;
    this.active = 0;
    this.closing = null;
  }

  async run(operation) {
    if (typeof operation !== "function") {
      throw new TypeError("operation must be a function");
    }

    // A new request must not open a connection while the previous wave is
    // still closing the shared Mongoose client.
    while (this.closing) await this.closing;

    this.active += 1;
    try {
      return await operation();
    } finally {
      this.active -= 1;
      if (this.active === 0) await this.closeWhenIdle();
    }
  }

  async closeWhenIdle() {
    if (this.closing) return this.closing;

    // Publish the promise before yielding so another request waits for close.
    const closing = Promise.resolve()
      .then(() => this.closeConnection())
      .catch((error) => {
        this.onCloseError(error);
      });
    this.closing = closing;
    try {
      await closing;
    } finally {
      if (this.closing === closing) this.closing = null;
    }
  }
}
