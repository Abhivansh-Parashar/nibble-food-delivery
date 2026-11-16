import { useState } from "react";
import { Link } from "react-router-dom";
import { isFavorite, toggleFavorite } from "../favorites";

const localCovers = {
  "North Indian": "/food/butter-chicken.jpg",
  Chinese: "/food/maggi.jpg",
  Pizza: "/food/garlic-bread.jpg",
  Burgers: "/food/chicken-tikka.jpg",
  Biryani: "/food/biryani.jpg",
  Cafe: "/food/croissant.jpg"
};

function badgeFor(restaurant) {
  if (restaurant.deliveryFee === 0) return "Free delivery";
  if (restaurant.rating >= 4.5) return "Top rated";
  if (restaurant.prepTimeMins <= 20) return "Fast delivery";
  return "Popular near campus";
}

export default function RestaurantCard({ restaurant }) {
  const [saved, setSaved] = useState(() => isFavorite(restaurant._id));
  const toggle = (event) => {
    event.preventDefault();
    setSaved(toggleFavorite(restaurant._id));
  };
  const area = restaurant.address?.split(",").slice(1, 3).join(",").trim() || "Rajpura";
  const localCover = restaurant.cuisines?.map((cuisine) => localCovers[cuisine]).find(Boolean) || "/food/veg-curry.jpg";

  return <Link to={`/restaurant/${restaurant._id}`} className="restaurant-card">
    <div className="restaurant-image" style={{ backgroundImage: `url(${localCover})` }}>
      <span className="image-badge">{badgeFor(restaurant)}</span>
      <span className={restaurant.isOpen ? "open-tag open" : "open-tag closed"}>{restaurant.isOpen ? "Open" : "Closed"}</span>
    </div>
    <button className={saved ? "heart saved" : "heart"} onClick={toggle} aria-label={saved ? "Remove from favourites" : "Save restaurant"}>{saved ? "♥" : "♡"}</button>
    <div className="restaurant-info">
      <div><h3>{restaurant.name}</h3><p>{restaurant.cuisines?.join(" · ")}</p></div>
      <span className="rating">★ {restaurant.rating?.toFixed(1) || "New"}</span>
    </div>
    <div className="restaurant-location">⌖ {area}</div>
    <div className="restaurant-meta">
      <span>⌁ {restaurant.prepTimeMins} min</span>
      <span>₹{restaurant.priceForTwo} for two</span>
      <span className="delivery-fee">{restaurant.deliveryFee === 0 ? "Free delivery" : `₹${restaurant.deliveryFee} delivery`}</span>
    </div>
  </Link>;
}
