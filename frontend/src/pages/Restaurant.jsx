import { useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useSelector } from "react-redux";
import { api, getErrorMessage } from "../api";
import MenuItem from "../components/MenuItem";
import { isFavorite, toggleFavorite } from "../favorites";

const fallbackCover = "https://images.unsplash.com/photo-1513104890138-7c749659a591?auto=format&fit=crop&w=1800&q=85";
const lineTotal = (item) => (item.unitPrice + (item.addOns ?? []).reduce((sum, addOn) => sum + addOn.price, 0)) * item.quantity;
const categoryOrder = ["Recommended", "Trending", "Combos", "Starters", "Pizza", "Burgers", "Wraps & Rolls", "Momos", "Sandwiches", "Pasta", "Cafe Bites", "Chinese", "South Indian", "Main Course", "Breads", "Rice & Biryani", "Healthy", "Sides", "Bakery", "Sweets", "Desserts", "Beverages"];
const categoryRank = (category) => {
  const index = categoryOrder.indexOf(category);
  return index === -1 ? categoryOrder.length : index;
};

export default function Restaurant({ onToast }) {
  const { id } = useParams();
  const cart = useSelector((state) => state.cart.cart);
  const [restaurant, setRestaurant] = useState(null);
  const [menu, setMenu] = useState([]);
  const [active, setActive] = useState("");
  const [query, setQuery] = useState("");
  const [vegOnly, setVegOnly] = useState(false);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    api.get(`/restaurants/${id}`)
      .then(({ data }) => {
        setRestaurant(data.restaurant);
        setMenu(data.menu);
        setActive(data.menu[0]?.category || "");
        setSaved(isFavorite(id));
      })
      .catch((error) => onToast(getErrorMessage(error)));
  }, [id, onToast]);

  const filteredMenu = useMemo(() => menu.filter((item) =>
    (!vegOnly || item.isVeg) && item.name.toLowerCase().includes(query.toLowerCase().trim())
  ), [menu, query, vegOnly]);
  const categories = useMemo(() => [...new Set(filteredMenu.map((item) => item.category))].sort((a, b) => categoryRank(a) - categoryRank(b)), [filteredMenu]);
  const cartItems = cart?.restaurantId?._id === id ? cart.items : [];
  const cartCount = cartItems.reduce((sum, item) => sum + item.quantity, 0);
  const cartTotal = cartItems.reduce((sum, item) => sum + lineTotal(item), 0);

  useEffect(() => {
    if (!categories.length) {
      setActive("");
      return undefined;
    }

    const sections = categories
      .map((category) => document.getElementById(category))
      .filter(Boolean);
    const observer = new IntersectionObserver((entries) => {
      const visible = entries
        .filter((entry) => entry.isIntersecting)
        .sort((a, b) => Math.abs(a.boundingClientRect.top - 152) - Math.abs(b.boundingClientRect.top - 152));
      if (visible[0]) setActive(visible[0].target.id);
    }, { rootMargin: "-152px 0px -55% 0px", threshold: [0, 0.1, 0.5] });

    sections.forEach((section) => observer.observe(section));
    return () => observer.disconnect();
  }, [categories]);

  if (!restaurant) return <div className="page-loading">Loading the menu...</div>;

  const jumpTo = (category) => {
    setActive(category);
    const section = document.getElementById(category);
    section?.scrollIntoView({ behavior: "smooth", block: "start" });
    [...document.querySelectorAll('[aria-label="Menu categories"] [data-category]')]
      .find((button) => button.dataset.category === category)
      ?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  };
  const save = () => {
    const next = toggleFavorite(id);
    setSaved(next);
    onToast(next ? "Saved to favourites" : "Removed from favourites");
  };

  return <div className="restaurant-page">
    <div className="restaurant-cover" style={{ backgroundImage: `url(${restaurant.coverImage || fallbackCover})` }}>
      <div className="cover-shade" />
      <Link to="/" className="back-button">← Back</Link>
      <button className={saved ? "save-button saved" : "save-button"} onClick={save}>{saved ? "♥ Saved" : "♡ Save"}</button>
    </div>

    <div className="restaurant-header">
      <div>
        <span className="eyebrow">THE NIBBLE EDIT · RAJPURA</span>
        <h1>{restaurant.name}</h1>
        <p>{restaurant.description}</p>
        <div className="restaurant-detail-row">
          <span className="rating">★ {restaurant.rating?.toFixed(1)}</span>
          <span>⌁ {restaurant.prepTimeMins} min</span>
          <span>₹{restaurant.priceForTwo} for two</span>
          <span>{restaurant.cuisines?.join(" · ")}</span>
        </div>
      </div>
      <div className="open-card">
        <span className="open-dot" />{restaurant.isOpen ? "Open now" : "Currently closed"}
        <small>{restaurant.deliveryFee === 0 ? "Free delivery" : `₹${restaurant.deliveryFee} delivery fee`}</small>
      </div>
    </div>

    <div className="menu-toolbar">
      <div className="menu-search"><span>⌕</span><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder={`Search ${restaurant.name}'s menu`} />{query && <button onClick={() => setQuery("")} aria-label="Clear menu search">×</button>}</div>
      <button className={vegOnly ? "veg-toggle active" : "veg-toggle"} onClick={() => setVegOnly(!vegOnly)}><i /> Veg only</button>
    </div>

    <div className="menu-tabs" role="tablist" aria-label="Menu categories">
      {categories.map((category) => <button key={category} role="tab" data-category={category} aria-selected={active === category} className={active === category ? "menu-tab active" : "menu-tab"} onClick={() => jumpTo(category)}>
        {category}<span>{filteredMenu.filter((item) => item.category === category).length}</span>
      </button>)}
    </div>
    <div className="menu-sections">
      {categories.length ? categories.map((category) => {
        const items = filteredMenu.filter((item) => item.category === category);
        return <section key={category} id={category} className="menu-section">
          <div className="menu-section-head">
            <h2>{category}</h2>
            <span>{items.length} {items.length === 1 ? "dish" : "dishes"}</span>
          </div>
          <div className="menu-grid">
            {items.map((item) => <MenuItem key={item._id} item={item} restaurantId={id} onToast={onToast} />)}
          </div>
        </section>;
      }) : <div className="empty menu-empty"><span>◌</span><h3>No dishes found</h3><p>Try another search or turn off the veg filter.</p></div>}
    </div>

    {cartCount > 0 && <Link to="/checkout" className="floating-cart">
      <span><b>{cartCount}</b> items</span>
      <strong>View cart <span>₹{cartTotal}</span> →</strong>
    </Link>}
  </div>;
}
