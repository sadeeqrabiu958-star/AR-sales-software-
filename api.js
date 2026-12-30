const API = {
  baseURL: "/api",

  async request(endpoint, options = {}) {
    const response = await fetch(
      this.baseURL + endpoint,
      {
        ...options,
        headers: {
          "Content-Type": "application/json",
          ...options.headers
        }
      }
    );

    const data = await response.json();

    if (!response.ok) {
      throw new Error(
        data.error || "Something went wrong"
      );
    }

    return data;
  },

  get(endpoint) {
    return this.request(endpoint);
  },

  post(endpoint, data) {
    return this.request(endpoint, {
      method: "POST",
      body: JSON.stringify(data)
    });
  },

  delete(endpoint) {
    return this.request(endpoint, {
      method: "DELETE"
    });
  }
};
