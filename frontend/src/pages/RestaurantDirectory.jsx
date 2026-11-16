import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api, getErrorMessage } from "../api";
import RestaurantCard from "../components/RestaurantCard";
import { isFavorite } from "../favorites";

export default function RestaurantDirectory({ mode = "all", onToast }) {
  const [restaurants, setRestaurants] = useState([]);
  const [searchParams] = useSearchParams();
  const [loading, setLoading] = useState(true);
  const query = searchParams.get("q")?.toLowerCase().trim() || "";

  useEffect(() => {
    api.get("/restaurants/all")
      .then(({ data }) => setRestaurants(data.restaurants))
      .catch((error) => onToast(getErrorMessage(error)))
      .finally(() => setLoading(false));
  }, [onToast]);

  const visible = useMemo(() => restaurants.filter((restaurant) => {
    const matchesSearch = !query || `${restaurant.name} ${restaurant.cuisines?.join(" ")} ${restaurant.address}`.toLowerCase().includes(query);
    return matchesSearch && (mode !== "favorites" || isFavorite(restaurant._id));
  }), [restaurants, query, mode]);

  return <div className="directory-page">
    <Link to="/" className="back-link">← Back home</Link>
    <span className="eyebrow">{mode === "favorites" ? "SAVED FOR LATER" : "DISCOVER SOMETHING DELICIOUS"}</span>
    <h1>{mode === "favorites" ? <>Your <em>favourites.</em></> : <>All restaurants <em>near you.</em></>}</h1>
    <p className="directory-subtitle">{mode === "favorites" ? "Every kitchen you saved, all in one place." : "Browse every seeded kitchen in the catalog."}</p>
    {loading ? <div className="restaurant-grid directory-grid">{[1, 2, 3, 4].map((item) => <div className="skeleton" key={item} />)}</div>
      : visible.length ? <div className="restaurant-grid directory-grid">{visible.map((restaurant) => <RestaurantCard key={restaurant._id} restaurant={restaurant} />)}</div>
        : <div className="empty"><span>♡</span><h2>{mode === "favorites" ? "No favourites yet" : "No restaurants found"}</h2><p>{mode === "favorites" ? "Tap the heart on a restaurant to save it here." : "Try a different search."}</p></div>}
  </div>;
}
