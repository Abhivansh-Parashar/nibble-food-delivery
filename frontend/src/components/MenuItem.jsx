import { useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import { api, getErrorMessage } from "../api";
import { setCart } from "../store";

const fallbackImage = "/food/veg-curry.jpg";

export default function MenuItem({ item, restaurantId, onToast }) {
  const dispatch = useDispatch();
  const cart = useSelector((state) => state.cart.cart);
  const cartItems = cart?.restaurantId?._id === restaurantId ? cart.items : [];
  const quantity = cartItems.find((cartItem) => cartItem.menuItemId === item._id)?.quantity || 0;
  const [selectedAddOns, setSelectedAddOns] = useState([]);
  const [customizing, setCustomizing] = useState(false);

  const changeQuantity = async (delta) => {
    const next = quantity + delta;
    try {
      const current = cartItems.map(({ menuItemId, quantity: count, addOns }) => ({ menuItemId, quantity: count, addOns: addOns || [] }));
      if (next <= 0) {
        const items = current.filter((cartItem) => cartItem.menuItemId !== item._id);
        if (!items.length) {
          await api.delete("/cart");
          dispatch(setCart(null));
        } else {
          const { data } = await api.put("/cart", { restaurantId, items });
          dispatch(setCart(data.cart));
        }
        return;
      }
      const existing = current.find((cartItem) => cartItem.menuItemId === item._id);
      const items = existing
        ? current.map((cartItem) => cartItem.menuItemId === item._id ? { ...cartItem, quantity: next } : cartItem)
        : [...current, { menuItemId: item._id, quantity: next, addOns: selectedAddOns }];
      const { data } = await api.put("/cart", { restaurantId, items });
      dispatch(setCart(data.cart));
    } catch (error) {
      onToast(getErrorMessage(error));
    }
  };

  const addToCart = () => {
    if (item.addOns?.length && !customizing) { setCustomizing(true); return; }
    changeQuantity(1);
  };
  return <article className={item.isAvailable ? "menu-item" : "menu-item unavailable"}>
    <div className="menu-copy">
      <span className={item.isVeg ? "veg-icon" : "nonveg-icon"}>●</span>
      <h3>{item.name}</h3>
      <strong>₹{item.price}</strong>
      {item.description && <p>{item.description}</p>}
      {item.addOns?.length > 0 && <small>Customisable · {item.addOns.length} add-ons</small>}
    </div>
    <div className="menu-image-wrap">
      <img src={item.image || fallbackImage} alt={item.name} loading="lazy" onError={(event) => { event.currentTarget.onerror = null; event.currentTarget.src = fallbackImage; }} />
      {customizing && <div className="addon-picker"><b>Customize your {item.name}</b>{item.addOns.map((addOn) => <label key={addOn.name}><input type="checkbox" checked={selectedAddOns.some((entry) => entry.name === addOn.name)} onChange={() => setSelectedAddOns((current) => current.some((entry) => entry.name === addOn.name) ? current.filter((entry) => entry.name !== addOn.name) : [...current, addOn])} />{addOn.name} <span>+₹{addOn.price}</span></label>)}<button type="button" className="primary-button" onClick={() => { setCustomizing(false); changeQuantity(1); }}>Add item</button></div>}
      {quantity > 0 ? <div className="qty-stepper" aria-label={`${item.name} quantity`}>
        <button type="button" onClick={() => changeQuantity(-1)} aria-label={`Remove one ${item.name}`}>−</button>
        <span>{quantity}</span>
        <button type="button" onClick={() => changeQuantity(1)} disabled={quantity >= 20} aria-label={`Add one more ${item.name}`}>+</button>
      </div> :       <button className="add-button" onClick={addToCart} disabled={!item.isAvailable}>{item.isAvailable ? "ADD" : "Unavailable"} {item.isAvailable && <b>＋</b>}</button>}
    </div>
  </article>;
}
