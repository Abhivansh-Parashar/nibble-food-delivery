import axios from "axios";

const apiUrl = import.meta.env.VITE_API_URL || "http://localhost:5000/api";
export const socketUrl = import.meta.env.VITE_SOCKET_URL || apiUrl.replace(/\/api\/?$/, "");

export const api = axios.create({
  baseURL: apiUrl,
  withCredentials: true,
  headers: { "X-App-Role": "customer" }
});

export const getErrorMessage = (error) =>
  error.response?.data?.message || "Something went wrong. Please try again.";
