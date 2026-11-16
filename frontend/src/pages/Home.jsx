import { useEffect, useMemo, useState } from "react";
import { api, getErrorMessage } from "../api";
import RestaurantCard from "../components/RestaurantCard";
import { Link, useSearchParams } from "react-router-dom";
import { useDispatch, useSelector } from "react-redux";
import { clearCart as clearCartState, setCart } from "../store";
import "../dashboard.css";

const categories = [
  ["burger", "All"], ["dal", "North Indian"], ["maggi", "Chinese"], ["nuggets", "Fast Food"],
  ["biryani", "Biryani"], ["pizza", "Pizza"], ["burger", "Burgers"], ["gulab-jamun", "Desserts"],
  ["lassi", "Beverages"], ["veg-curry", "Healthy"]
];
const sorts = [
  ["recommended", "✦ Recommended"],
  ["fast", "Fast delivery"],
  ["rated", "Top rated"]
];
const localImages = {
  burger: "/food/chicken-tikka.jpg",
  noodles: "/food/maggi.jpg",
  pizza: "/food/garlic-bread.jpg",
  fries: "/food/nuggets.jpg",
  salad: "/food/veg-curry.jpg"
};
const heroSlides = [
  {
    image: "/food/maggi.jpg",
    eyebrow: "YOUR CRAVINGS, YOUR RULES ✦",
    title: <>Good food.<br /><em>Good mood.</em></>,
    text: "Discover local kitchens, cafe favourites and late-night comfort food, delivered hot.",
    cta: "Order Now"
  },
  {
    image: "/food/biryani.jpg",
    eyebrow: "BIG FLAVOURS, SMALL WAIT ✦",
    title: <>Biryani<br /><em>for the win.</em></>,
    text: "Aromatic bowls, generous portions and campus delivery whenever the craving hits.",
    cta: "Find biryani"
  },
  {
    image: "/food/butter-chicken.jpg",
    eyebrow: "COMFORT FOOD, DELIVERED ✦",
    title: <>Treat<br /><em>yourself.</em></>,
    text: "Discover local favourites and fresh deals from kitchens near you.",
    cta: "Explore kitchens"
  }
];

export default function Home({ onToast }) {
  const dispatch = useDispatch();
  const [searchParams] = useSearchParams();
  const cart = useSelector((state) => state.cart.cart);
  const [restaurants, setRestaurants] = useState([]);
  const [query, setQuery] = useState(() => searchParams.get("q") || "");
  const [filter, setFilter] = useState("All");
  const [sort, setSort] = useState("recommended");
  const [loading, setLoading] = useState(true);
  const [heroIndex, setHeroIndex] = useState(0);

  useEffect(() => {
    setQuery(searchParams.get("q") || "");
  }, [searchParams]);

  useEffect(() => {
    let active = true;
    const timer = setTimeout(() => {
      setLoading(true);
      api.get("/restaurants/all", { params: { search: query.trim() || undefined, category: filter === "All" ? undefined : filter } })
        .then(({ data }) => { if (active) setRestaurants(data.restaurants); })
        .catch((error) => { if (active) onToast(getErrorMessage(error)); })
        .finally(() => { if (active) setLoading(false); });
    }, 250);
    return () => { active = false; clearTimeout(timer); };
  }, [filter, onToast, query]);

  useEffect(() => {
    const timer = setInterval(() => setHeroIndex((current) => (current + 1) % heroSlides.length), 5000);
    return () => clearInterval(timer);
  }, []);

  const visible = useMemo(() => {
    const matches = restaurants;
    if (sort === "fast") return [...matches].sort((a, b) => a.prepTimeMins - b.prepTimeMins);
    if (sort === "rated") return [...matches].sort((a, b) => b.rating - a.rating);
    return matches;
  }, [restaurants, sort]);

  const openNow = restaurants.filter((restaurant) => restaurant.isOpen).length;
  const resetFilters = () => { setQuery(""); setFilter("All"); setSort("recommended"); };

  const cartItems = cart?.items || [];
  const itemTotal = cartItems.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0);
  const imageFor = (key) => localImages[key] || `/food/${key}.jpg`;
  const clearCart = async () => {
    if (!cartItems.length) return;
    try {
      await api.delete("/cart");
      dispatch(clearCartState());
    } catch (error) {
      onToast(getErrorMessage(error));
    }
  };
  const changeQuantity = async (menuItemId, delta) => {
    const restaurantId = cart?.restaurantId?._id || cart?.restaurantId;
    if (!restaurantId) return;
    const items = cartItems.flatMap((item) => {
      if (item.menuItemId !== menuItemId) return [{ menuItemId: item.menuItemId, quantity: item.quantity, addOns: item.addOns ?? [] }];
      const next = item.quantity + delta;
      return next > 0 ? [{ menuItemId: item.menuItemId, quantity: next, addOns: item.addOns ?? [] }] : [];
    });
    try {
      if (!items.length) {
        await api.delete("/cart");
        dispatch(clearCartState());
        return;
      }
      const { data } = await api.put("/cart", { restaurantId, items });
      dispatch(setCart(data.cart));
    } catch (error) {
      onToast(getErrorMessage(error));
    }
  };
  const hero = heroSlides[heroIndex];
  const showHeroResults = () => {
    setFilter("All");
    if (heroIndex === 1) {
      setQuery("biryani");
      setSort("recommended");
    } else if (heroIndex === 2) {
      setQuery("");
      setSort("rated");
    } else {
      setQuery("");
      setSort("recommended");
    }
    document.querySelector(".restaurant-section")?.scrollIntoView({ behavior: "smooth" });
  };
  const browseLateRestaurants = () => {
    setQuery("");
    setSort("recommended");
    document.querySelector(".restaurant-section")?.scrollIntoView({ behavior: "smooth" });
  };
  const selectCategory = (name) => {
    if (name === "All") {
      resetFilters();
      return;
    }
    setFilter(name);
  };
  const moveHero = (direction) => setHeroIndex((current) => (current + direction + heroSlides.length) % heroSlides.length);
  const sectionRestaurants = (offset) => visible.length ? visible.slice(offset, offset + 4) : [];

  return <div className="home-dashboard">
    <aside className="side-nav">
      <Link className="side-link active" to="/"><span>⌂</span>Home</Link>
      <Link className="side-link" to="/offers"><span>♢</span>Offers</Link>
      <Link className="side-link" to="/orders"><span>▣</span>Orders</Link>
      <Link className="side-link" to="/favorites"><span>♡</span>Favorites</Link>
    </aside>
    <div className="dashboard-content">
    <div className="dashboard-columns">
      <div className="dashboard-main">
    <section className="dashboard-hero" aria-label="Promotional offers">
      <div className="hero-copy">
        <span className="eyebrow">{hero.eyebrow}</span>
        <h1>{hero.title}</h1>
        <p>{hero.text}</p>
        <button className="primary-button hero-order" onClick={showHeroResults}>{hero.cta}&nbsp; →</button>
      </div>
      <div className="hero-art">
        <span className="sticker sticker-one">HOT<br />RIGHT<br />NOW</span>
        <img className="hero-food" src={hero.image} alt="Featured food" />
        <div className="orbit orbit-one" />
        <div className="orbit orbit-two" />
      </div>
      <button className="hero-arrow hero-prev" onClick={() => moveHero(-1)} aria-label="Previous promotion">‹</button>
      <button className="hero-arrow hero-next" onClick={() => moveHero(1)} aria-label="Next promotion">›</button>
    </section>
    <section className="category-section">
      <div className="category-row">
        {categories.map(([icon, name]) => <button key={name} className={filter === name ? "category active" : "category"} onClick={() => selectCategory(name)}><img src={imageFor(icon)} alt="" /><b>{name}</b></button>)}
      </div>
    </section>
    <section className="section restaurant-section dashboard-restaurants" id="top-picks">
      <div className="section-heading">
        <h2>Top picks for you</h2><Link className="text-button" to="/restaurants">See all →</Link>
      </div>
      {loading ? <div className="loading-grid">{[1, 2, 3, 4, 5, 6].map((item) => <div className="skeleton" key={item} />)}</div>
        : visible.length ? <div className="restaurant-grid">{visible.slice(0, 4).map((restaurant) => <RestaurantCard key={restaurant._id} restaurant={restaurant} />)}</div>
          : <div className="empty"><span>◌</span><h3>No matches yet</h3><p>Try another craving or clear the filters.</p><button className="primary-button inline-button" onClick={resetFilters}>Show everything →</button></div>}
    </section>
    <DiscoverySection title="Recommended for you" restaurants={sectionRestaurants(4)} />
    <DiscoverySection title="Popular near you" restaurants={sectionRestaurants(8)} />
    <section className="discovery-section deals-section">
      <div className="section-heading"><h2>Great deals today</h2><Link className="text-button" to="/offers">See all →</Link></div>
      <div className="deal-grid">
        {["NEW50", "NIBBLE20", "CAMPUS10"].map((code, index) => <button className="deal-card" key={code} onClick={() => onToast(`Use code ${code} at checkout`)}><span>{index === 0 ? "🎁" : index === 1 ? "⚡" : "🍔"}</span><div><b>{index === 0 ? "50% off your first order" : index === 1 ? "Save up to ₹100" : "Campus special deal"}</b><small>Use code <strong>{code}</strong></small></div></button>)}
      </div>
    </section>
    <section className="late-night-section">
      <div><span className="eyebrow">OPEN TILL 2 AM</span><h2>Late-night cravings?</h2><p>Hot comfort food is only a few taps away.</p><button className="primary-button" onClick={() => { setQuery(""); setSort("recommended"); document.querySelector(".restaurant-section")?.scrollIntoView({ behavior: "smooth" }); }}>Browse restaurants →</button></div>
      <img src="/food/chicken-tikka.jpg" alt="Late night grilled food" />
    </section>
    </div>
    <aside className="dashboard-aside">
      <section className="cart-panel">
        <div className="cart-heading"><h2>Your Cart ({cartItems.length ? cartItems.reduce((sum, item) => sum + item.quantity, 0) : 0})</h2><button onClick={clearCart}>Clear all</button></div>
        {cartItems.length ? cartItems.map((item) => <div className="mini-cart-item" key={item.menuItemId}><img src={item.image || imageFor("biryani")} alt="" onError={(event) => { event.currentTarget.onerror = null; event.currentTarget.src = imageFor("biryani"); }} /><div><b>{item.name}</b><strong>₹{item.unitPrice}</strong></div><span className="mini-qty-stepper"><button type="button" onClick={() => changeQuantity(item.menuItemId, -1)} aria-label={`Decrease ${item.name}`}>−</button><b>{item.quantity}</b><button type="button" onClick={() => changeQuantity(item.menuItemId, 1)} aria-label={`Increase ${item.name}`}>+</button></span></div>) : <div className="cart-empty"><span>🛒</span><p>Your cart is waiting for something delicious.</p></div>}
        <PromoCode onToast={onToast} />
        <div className="bill"><p>Item Total <b>₹{itemTotal}</b></p><p>Delivery Fee <b>₹{cart?.restaurantId?.deliveryFee || 30}</b></p><p>Platform Fee <b>₹10</b></p><hr /><h3>Total <b>₹{itemTotal + (cartItems.length ? cart?.restaurantId?.deliveryFee || 30 : 0) + (cartItems.length ? 10 : 0)}</b></h3></div>
        <Link className="checkout-button" to="/checkout">Proceed to Checkout&nbsp; →</Link>
      </section>
      <div className="offer-card"><span>🎁</span><div><b>Get 50% OFF</b><small>On your first order</small><em>Use Code NEW50</em></div></div>
      <div className="late-card" role="button" tabIndex={0} style={{ cursor: "pointer" }} onClick={browseLateRestaurants} onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          browseLateRestaurants();
        }
      }}><b>Late Night Cravings?</b><small>We've got you covered. →</small><span>Open till 2 AM</span></div>
    </aside>
    </div>
    </div>
  </div>;
}

function DiscoverySection({ title, restaurants }) {
  return <section className="discovery-section">
    <div className="section-heading"><h2>{title}</h2><Link className="text-button" to="/restaurants">See all →</Link></div>
    {restaurants.length ? <div className="restaurant-grid">{restaurants.map((restaurant) => <RestaurantCard key={`${title}-${restaurant._id}`} restaurant={restaurant} />)}</div> : <p className="muted discovery-empty">More delicious picks are coming up soon.</p>}
  </section>;
}

function PromoCode({ onToast }) {
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState("");
  return open ? <form className="promo-editor" onSubmit={(event) => { event.preventDefault(); const value = code.trim().toUpperCase(); if (["NEW50", "NIBBLE20", "CAMPUS10"].includes(value)) onToast(`${value} applied at checkout.`); else onToast("Try NEW50, NIBBLE20 or CAMPUS10."); }}><input value={code} onChange={(event) => setCode(event.target.value)} placeholder="Enter promo code" /><button>Apply</button></form> : <button className="promo-line" onClick={() => setOpen(true)}>▣ <span>Apply promo code</span><b>›</b></button>;
}
