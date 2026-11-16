import { configureStore, createSlice } from "@reduxjs/toolkit";

const cartSlice = createSlice({
  name: "cart",
  initialState: { cart: null, syncing: false },
  reducers: {
    setCart: (state, action) => { state.cart = action.payload; },
    setSyncing: (state, action) => { state.syncing = action.payload; },
    clearCart: (state) => { state.cart = null; }
  }
});

const authSlice = createSlice({
  name: "auth",
  initialState: { user: null, loading: true },
  reducers: {
    setUser: (state, action) => { state.user = action.payload; state.loading = false; },
    finishAuth: (state) => { state.loading = false; }
  }
});

export const { setCart, setSyncing, clearCart } = cartSlice.actions;
export const { setUser, finishAuth } = authSlice.actions;
export const store = configureStore({ reducer: { cart: cartSlice.reducer, auth: authSlice.reducer } });
