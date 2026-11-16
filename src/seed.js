import { randomBytes } from "node:crypto";
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import mongoose from "mongoose";
import { connectDatabase } from "./config/db.js";
import { User } from "./models/User.js";
import { Restaurant } from "./models/Restaurant.js";
import { MenuItem } from "./models/MenuItem.js";
import { Cart } from "./models/Cart.js";
import { dishImage } from "./data/dishImages.js";
import { hashPassword } from "./services/authService.js";

// Eateries around Rajpura and the Chitkara University campus. Names and areas are
// based on real local places; menus, prices and coordinates are demo data.
const photo = (id) => `https://images.unsplash.com/photo-${id}?auto=format&fit=crop&w=800&q=80`;
const d = (name, price, isVeg, category, description = "") => ({ name, price, isVeg, category, description });

const pools = {
  punjabi: [
    d("Butter Chicken", 349, false, "Main Course", "Tandoori chicken simmered in a silky tomato-butter gravy."),
    d("Paneer Butter Masala", 289, true, "Main Course", "Soft paneer cubes in a rich, mildly sweet makhani gravy."),
    d("Dal Makhani", 229, true, "Main Course", "Black lentils slow-cooked overnight with butter and cream."),
    d("Kadai Chicken", 319, false, "Main Course"),
    d("Rara Chicken", 339, false, "Main Course"),
    d("Shahi Paneer", 299, true, "Main Course"),
    d("Pindi Chole", 199, true, "Main Course", "Tangy dark chickpeas finished with amchur and ginger."),
    d("Rajma Masala", 199, true, "Main Course"),
    d("Sarson Ka Saag", 249, true, "Main Course", "Punjabi winter classic served with a generous butter tadka."),
    d("Kadhi Pakora", 189, true, "Main Course"),
    d("Amritsari Fish", 369, false, "Main Course"),
    d("Mutton Rogan Josh", 449, false, "Main Course"),
    d("Chicken Lababdar", 329, false, "Main Course"),
    d("Malai Kofta", 279, true, "Main Course"),
    d("Palak Paneer", 269, true, "Main Course"),
    d("Aloo Gobi", 189, true, "Main Course"),
    d("Mix Veg", 209, true, "Main Course"),
    d("Butter Naan", 49, true, "Breads"),
    d("Garlic Naan", 69, true, "Breads", "Blistered naan loaded with garlic and coriander."),
    d("Laccha Paratha", 59, true, "Breads"),
    d("Tandoori Roti", 25, true, "Breads"),
    d("Stuffed Kulcha", 79, true, "Breads"),
    d("Missi Roti", 45, true, "Breads"),
    d("Jeera Rice", 149, true, "Rice & Biryani"),
    d("Veg Pulao", 179, true, "Rice & Biryani"),
    d("Chicken Biryani", 299, false, "Rice & Biryani"),
    d("Tandoori Chicken (Half)", 329, false, "Starters", "Charred in the tandoor and finished with chaat masala."),
    d("Paneer Tikka", 269, true, "Starters", "Smoky paneer skewers with peppers, onion and mint chutney."),
    d("Hara Bhara Kebab", 199, true, "Starters"),
    d("Amritsari Kulcha Platter", 179, true, "Combos", "Crisp stuffed kulcha with chole, butter and onion salad.")
  ],
  chinese: [
    d("Veg Hakka Noodles", 179, true, "Chinese"),
    d("Chicken Hakka Noodles", 229, false, "Chinese"),
    d("Veg Manchurian", 189, true, "Chinese", "Crisp veg dumplings tossed in a tangy Manchurian sauce."),
    d("Chicken Manchurian", 249, false, "Chinese"),
    d("Chilli Paneer", 219, true, "Chinese"),
    d("Chilli Chicken", 259, false, "Chinese"),
    d("Schezwan Fried Rice", 199, true, "Chinese"),
    d("Chicken Fried Rice", 239, false, "Chinese"),
    d("Honey Chilli Potato", 169, true, "Chinese", "Sticky-sweet potato fingers with a chilli kick."),
    d("Crispy Corn", 149, true, "Chinese"),
    d("Veg Spring Rolls", 129, true, "Starters"),
    d("Chicken Lollipop (6 pcs)", 249, false, "Starters"),
    d("Kung Pao Chicken", 269, false, "Chinese"),
    d("Veg Momos (8 pcs)", 99, true, "Momos"),
    d("Chicken Momos (8 pcs)", 129, false, "Momos"),
    d("Tandoori Momos (8 pcs)", 159, true, "Momos", "Steamed momos finished in the tandoor with spicy chutney."),
    d("Chilli Garlic Noodles", 189, true, "Chinese"),
    d("Triple Schezwan Rice", 249, false, "Chinese"),
    d("Hot & Sour Soup", 119, true, "Chinese"),
    d("Chicken Sweet Corn Soup", 139, false, "Chinese"),
    d("Paneer Chilli Dry", 229, true, "Starters"),
    d("Veg Spring Roll Platter", 179, true, "Starters")
  ],
  streetFood: [
    d("Paneer Tikka Roll", 129, true, "Wraps & Rolls"),
    d("Chicken Seekh Roll", 149, false, "Wraps & Rolls"),
    d("Egg Roll", 99, false, "Wraps & Rolls"),
    d("Aloo Tikki Chaat", 89, true, "Starters"),
    d("Golgappa Platter", 69, true, "Starters", "Six puris with spiced water, sweet chutney and masala."),
    d("Papdi Chaat", 89, true, "Starters"),
    d("Rajpura Sandwich", 79, true, "Sandwiches", "The local favourite: layered veggies, chutney and plenty of butter."),
    d("Grilled Veg Sandwich", 99, true, "Sandwiches"),
    d("Chicken Club Sandwich", 149, false, "Sandwiches"),
    d("Soya Chaap Masala", 199, true, "Main Course"),
    d("Malai Chaap", 179, true, "Starters"),
    d("Tandoori Chaap", 189, true, "Starters"),
    d("Veg Chowmein", 129, true, "Chinese"),
    d("Chicken Chowmein", 159, false, "Chinese"),
    d("Bread Pakora", 49, true, "Starters"),
    d("Samosa (2 pcs)", 39, true, "Starters"),
    d("Chole Bhature", 149, true, "Combos", "Fluffy bhature with slow-cooked chole and pickled onion."),
    d("Amritsari Chole Kulche", 139, true, "Combos"),
    d("Paneer Kathi Roll", 139, true, "Wraps & Rolls"),
    d("Chicken Momos (8 pcs)", 129, false, "Momos"),
    d("Masala Fries", 99, true, "Sides"),
    d("Cheese Corn Nuggets", 129, true, "Sides")
  ],
  southIndian: [
    d("Plain Dosa", 89, true, "South Indian"),
    d("Masala Dosa", 119, true, "South Indian", "Crisp dosa folded over spiced potato masala."),
    d("Mysore Masala Dosa", 149, true, "South Indian"),
    d("Cheese Dosa", 169, true, "South Indian"),
    d("Paneer Dosa", 159, true, "South Indian"),
    d("Onion Uttapam", 129, true, "South Indian"),
    d("Tomato Uttapam", 129, true, "South Indian"),
    d("Idli Sambhar", 79, true, "South Indian"),
    d("Medu Vada", 69, true, "South Indian"),
    d("Rava Dosa", 139, true, "South Indian"),
    d("Ghee Podi Dosa", 149, true, "South Indian"),
    d("Curd Rice", 119, true, "South Indian"),
    d("Lemon Rice", 109, true, "South Indian"),
    d("Rava Kesari", 89, true, "Desserts"),
    d("Filter Coffee", 49, true, "Beverages"),
    d("Masala Chai", 29, true, "Beverages")
  ],
  cafe: [
    d("Classic Grilled Sandwich", 129, true, "Sandwiches"),
    d("Paneer Tikka Sandwich", 159, true, "Sandwiches"),
    d("Chicken Mayo Sandwich", 179, false, "Sandwiches"),
    d("Veg Cheese Maggi", 99, true, "Cafe Bites"),
    d("Peri Peri Fries", 119, true, "Sides"),
    d("Cheesy Loaded Fries", 159, true, "Sides"),
    d("Chicken Wings (6 pcs)", 249, false, "Starters"),
    d("BBQ Chicken Wings", 269, false, "Starters"),
    d("Alfredo Pasta", 219, true, "Pasta"),
    d("Arrabbiata Pasta", 199, true, "Pasta"),
    d("Chicken Pesto Pasta", 269, false, "Pasta"),
    d("Mac & Cheese", 219, true, "Pasta"),
    d("Veg Burger", 149, true, "Burgers"),
    d("Crispy Chicken Burger", 199, false, "Burgers"),
    d("French Fries", 99, true, "Sides"),
    d("Potato Wedges", 119, true, "Sides"),
    d("Nachos with Salsa", 159, true, "Cafe Bites"),
    d("Cheese Garlic Bread", 129, true, "Sides"),
    d("Veg Quesadilla", 179, true, "Cafe Bites"),
    d("Chicken Quesadilla", 219, false, "Cafe Bites"),
    d("Cold Coffee", 149, true, "Beverages"),
    d("Oreo Shake", 169, true, "Beverages"),
    d("Brownie with Ice Cream", 179, true, "Desserts", "Warm fudge brownie with vanilla ice cream."),
    d("Blueberry Cheesecake", 199, true, "Desserts")
  ],
  pizza: [
    d("Margherita Pizza", 149, true, "Pizza"),
    d("Farmhouse Pizza", 249, true, "Pizza"),
    d("Paneer Makhani Pizza", 279, true, "Pizza", "Butter-makhani base with paneer, onion and capsicum."),
    d("Veggie Supreme Pizza", 269, true, "Pizza"),
    d("Chicken Tikka Pizza", 299, false, "Pizza"),
    d("Pepperoni Pizza", 329, false, "Pizza"),
    d("BBQ Chicken Pizza", 319, false, "Pizza"),
    d("Cheese Burst Margherita", 219, true, "Pizza"),
    d("Corn & Cheese Pizza", 199, true, "Pizza"),
    d("Mushroom Olive Pizza", 259, true, "Pizza"),
    d("Tandoori Paneer Pizza", 289, true, "Pizza"),
    d("Peri Peri Chicken Pizza", 329, false, "Pizza"),
    d("Garlic Breadsticks", 99, true, "Sides"),
    d("Cheesy Dip", 39, true, "Sides"),
    d("Choco Lava Cake", 99, true, "Desserts"),
    d("Veg Pasta Italiano", 189, true, "Pasta")
  ],
  burgers: [
    d("Aloo Tikki Burger", 79, true, "Burgers"),
    d("Veg Cheese Burger", 119, true, "Burgers"),
    d("Paneer Crispy Burger", 149, true, "Burgers"),
    d("Chicken Maharaja Burger", 219, false, "Burgers", "Double chicken patty, cheese and smoky sauce."),
    d("Crispy Chicken Burger", 169, false, "Burgers"),
    d("Spicy Chicken Burger", 179, false, "Burgers"),
    d("Double Patty Chicken Burger", 259, false, "Burgers"),
    d("Veg Wrap", 129, true, "Wraps & Rolls"),
    d("Chicken Wrap", 159, false, "Wraps & Rolls"),
    d("Paneer Wrap", 149, true, "Wraps & Rolls"),
    d("Masala Fries", 99, true, "Sides"),
    d("Peri Peri Fries", 119, true, "Sides"),
    d("Chicken Nuggets (6 pcs)", 149, false, "Starters"),
    d("Veg Fingers (6 pcs)", 129, true, "Starters")
  ],
  chicken: [
    d("Fried Chicken (4 pcs)", 249, false, "Starters", "Crunchy outside, juicy inside, with a house spice mix."),
    d("Chicken Wings (6 pcs)", 239, false, "Starters"),
    d("Peri Peri Chicken", 289, false, "Starters"),
    d("Chicken Seekh Kebab", 219, false, "Starters"),
    d("Chicken Malai Tikka", 269, false, "Starters"),
    d("Tandoori Chicken (Half)", 329, false, "Starters"),
    d("Chicken Lollipop (6 pcs)", 249, false, "Starters"),
    d("Chicken Popcorn", 179, false, "Starters"),
    d("Chicken Curry", 299, false, "Main Course"),
    d("Butter Chicken", 349, false, "Main Course"),
    d("Chicken Biryani", 299, false, "Rice & Biryani"),
    d("Chicken Roll", 149, false, "Wraps & Rolls"),
    d("Chicken Momos (8 pcs)", 129, false, "Momos"),
    d("Chicken Nuggets (6 pcs)", 149, false, "Starters")
  ],
  bakery: [
    d("Butter Croissant", 89, true, "Bakery"),
    d("Chocolate Croissant", 109, true, "Bakery"),
    d("Blueberry Muffin", 79, true, "Bakery"),
    d("Chocolate Chip Muffin", 79, true, "Bakery"),
    d("Red Velvet Pastry", 119, true, "Bakery"),
    d("Black Forest Pastry", 109, true, "Bakery"),
    d("Pineapple Pastry", 99, true, "Bakery"),
    d("Garlic Bread Loaf", 99, true, "Bakery"),
    d("Multigrain Bread", 69, true, "Bakery"),
    d("Choco Chip Cookies (4)", 79, true, "Bakery"),
    d("Cinnamon Roll", 99, true, "Bakery"),
    d("Fruit Cake Slice", 89, true, "Bakery")
  ],
  sweets: [
    d("Gulab Jamun (2 pcs)", 69, true, "Sweets"),
    d("Rasgulla (2 pcs)", 69, true, "Sweets"),
    d("Motichoor Ladoo (2 pcs)", 59, true, "Sweets"),
    d("Kaju Katli (100 g)", 149, true, "Sweets"),
    d("Besan Barfi (100 g)", 99, true, "Sweets"),
    d("Jalebi (250 g)", 99, true, "Sweets", "Crisp, syrup-soaked jalebi made fresh through the day."),
    d("Gajar Halwa", 119, true, "Sweets"),
    d("Moong Dal Halwa", 149, true, "Sweets"),
    d("Rasmalai (2 pcs)", 99, true, "Sweets"),
    d("Fruit Custard", 99, true, "Sweets"),
    d("Phirni", 89, true, "Sweets"),
    d("Vanilla Ice Cream", 79, true, "Desserts"),
    d("Chocolate Brownie", 129, true, "Desserts"),
    d("Chocolate Truffle Pastry", 119, true, "Bakery")
  ],
  desserts: [
    d("Gulab Jamun (2 pcs)", 69, true, "Sweets"),
    d("Vanilla Ice Cream", 79, true, "Desserts"),
    d("Chocolate Brownie", 129, true, "Desserts"),
    d("Choco Lava Cake", 99, true, "Desserts"),
    d("Red Velvet Pastry", 119, true, "Bakery"),
    d("Blueberry Cheesecake", 199, true, "Desserts"),
    d("Rasmalai (2 pcs)", 99, true, "Sweets"),
    d("Fruit Custard", 99, true, "Sweets"),
    d("Cinnamon Roll", 99, true, "Bakery"),
    d("Choco Chip Cookies (4)", 79, true, "Bakery")
  ],
  beverages: [
    d("Sweet Lassi", 79, true, "Beverages"),
    d("Mango Lassi", 99, true, "Beverages", "Thick Punjabi lassi blended with Alphonso mango."),
    d("Salted Lassi", 69, true, "Beverages"),
    d("Masala Chai", 29, true, "Beverages"),
    d("Filter Coffee", 49, true, "Beverages"),
    d("Cold Coffee", 149, true, "Beverages"),
    d("Cappuccino", 99, true, "Beverages"),
    d("Cafe Latte", 119, true, "Beverages"),
    d("Oreo Milkshake", 169, true, "Beverages"),
    d("Chocolate Shake", 159, true, "Beverages"),
    d("Mango Shake", 129, true, "Beverages"),
    d("Strawberry Shake", 139, true, "Beverages"),
    d("Virgin Mojito", 119, true, "Beverages"),
    d("Blue Lagoon Mocktail", 129, true, "Beverages"),
    d("Fresh Lime Soda", 79, true, "Beverages"),
    d("Buttermilk", 49, true, "Beverages"),
    d("Green Tea", 49, true, "Beverages"),
    d("Hot Chocolate", 119, true, "Beverages")
  ],
  healthy: [
    d("Greek Salad", 169, true, "Healthy"),
    d("Caesar Salad", 199, true, "Healthy"),
    d("Grilled Chicken Salad", 249, false, "Healthy"),
    d("Quinoa Bowl", 229, true, "Healthy"),
    d("Paneer Tikka Bowl", 219, true, "Healthy"),
    d("Chicken Protein Bowl", 269, false, "Healthy"),
    d("Fruit Bowl", 149, true, "Healthy"),
    d("Avocado Toast", 179, true, "Healthy"),
    d("Peanut Butter Toast", 129, true, "Healthy"),
    d("Masala Oats", 99, true, "Healthy"),
    d("Sprouts Chaat", 89, true, "Healthy"),
    d("Banana Peanut Smoothie", 149, true, "Beverages")
  ],
  sides: [
    d("French Fries", 89, true, "Sides"),
    d("Peri Peri Fries", 109, true, "Sides"),
    d("Cheesy Fries", 139, true, "Sides"),
    d("Potato Wedges", 109, true, "Sides"),
    d("Onion Rings", 99, true, "Sides"),
    d("Garlic Bread", 99, true, "Sides"),
    d("Cheesy Garlic Bread", 129, true, "Sides"),
    d("Coleslaw", 59, true, "Sides"),
    d("Tandoori Aloo", 149, true, "Starters"),
    d("Masala Papad", 49, true, "Starters")
  ],
  biryani: [
    d("Hyderabadi Chicken Biryani", 299, false, "Rice & Biryani"),
    d("Lucknowi Mutton Biryani", 379, false, "Rice & Biryani"),
    d("Veg Dum Biryani", 229, true, "Rice & Biryani"),
    d("Egg Biryani", 199, false, "Rice & Biryani"),
    d("Paneer Tikka Biryani", 259, true, "Rice & Biryani"),
    d("Chicken Tikka Biryani", 289, false, "Rice & Biryani"),
    d("Mutton Korma", 399, false, "Main Course"),
    d("Chicken Korma", 319, false, "Main Course")
  ]
};

const restaurantSpecs = [
  {
    name: "Punjab Brew Company", slug: "punjab-brew-company", area: "Prime Hub, near Chitkara University",
    address: "Prime Hub, Chandigarh-Patiala Highway, near Chitkara University, Rajpura, Punjab 140401",
    coordinates: [76.6558, 30.5168], cuisines: ["North Indian", "Continental", "Cafe", "Beverages"],
    description: "Big-campus cafe and kitchen with a full North Indian spread, pizzas and cold brews.",
    rating: 4.5, priceForTwo: 1100, prepTimeMins: 30, deliveryFee: 0,
    pools: ["punjabi", "cafe", "pizza"], cover: "1554118811-1e0d58224f24"
  },
  {
    name: "Shere-E-Punjab", slug: "shere-e-punjab", area: "Chitkara University campus",
    address: "Chitkara University, Jansla, Rajpura, Punjab 140401",
    coordinates: [76.6598, 30.5160], cuisines: ["Punjabi", "North Indian"],
    description: "Campus canteen favourite for butter chicken, parathas and quick student combos.",
    rating: 4.3, priceForTwo: 600, prepTimeMins: 25, deliveryFee: 20,
    pools: ["punjabi", "streetFood"], cover: "1585937421612-70a008356fbe"
  },
  {
    name: "Star Cute Motel & Restaurant", slug: "star-cute-motel", area: "NH-7, near Chitkara University",
    address: "Chandigarh-Patiala National Highway, near Chitkara University, Rajpura, Punjab",
    coordinates: [76.6645, 30.5139], cuisines: ["Punjabi", "Chinese", "North Indian"],
    description: "Highway stop with hearty Punjabi plates and a long Chinese menu.",
    rating: 4.0, priceForTwo: 700, prepTimeMins: 30, deliveryFee: 30,
    pools: ["punjabi", "chinese"], cover: "1552566626-52f8b828add9"
  },
  {
    name: "Midway Dhaba", slug: "midway-dhaba", area: "Chandigarh-Patiala Highway",
    address: "Chandigarh-Patiala Highway, Rajpura, Punjab", coordinates: [76.6408, 30.5052],
    cuisines: ["Punjabi", "Dhaba", "North Indian"],
    description: "Classic highway dhaba serving tandoori rotis, dal makhani and hot chai.",
    rating: 4.4, priceForTwo: 500, prepTimeMins: 20, deliveryFee: 25,
    pools: ["punjabi", "streetFood"], cover: "1589302168068-964664d93dc0"
  },
  {
    name: "Hotel Mehfil", slug: "hotel-mehfil", area: "Rajpura-Patiala Road",
    address: "Rajpura-Patiala Road, Rajpura, Punjab", coordinates: [76.6180, 30.4965],
    cuisines: ["North Indian", "Mughlai", "Biryani"],
    description: "Family restaurant known for biryani, kebabs and rich Mughlai curries.",
    rating: 4.2, priceForTwo: 900, prepTimeMins: 35, deliveryFee: 40,
    pools: ["punjabi", "biryani"], cover: "1414235077428-338989a2e8c0"
  },
  {
    name: "The Firangi Pani", slug: "the-firangi-pani", area: "Gagan Chowk, Rajpura",
    address: "Gagan Chowk, Rajpura, Punjab", coordinates: [76.6045, 30.4890],
    cuisines: ["Cafe", "Continental", "Italian"],
    description: "Rajpura's hangout cafe for pasta, pizzas, loaded fries and long conversations.",
    rating: 4.3, priceForTwo: 800, prepTimeMins: 30, deliveryFee: 0,
    pools: ["cafe", "pizza", "healthy"], cover: "1559339352-11d035aa65de"
  },
  {
    name: "Daawat Restaurant", slug: "daawat-restaurant", area: "Rajpura",
    address: "Main Market, Rajpura, Punjab", coordinates: [76.5985, 30.4862],
    cuisines: ["North Indian", "Chinese"],
    description: "Neighbourhood restaurant with generous thalis and Indo-Chinese favourites.",
    rating: 4.1, priceForTwo: 650, prepTimeMins: 30, deliveryFee: 30,
    pools: ["punjabi", "chinese"], cover: "1555396273-367ea4eb4db5"
  },
  {
    name: "Hotel Ashoka", slug: "hotel-ashoka", area: "Rajpura",
    address: "Station Road, Rajpura, Punjab", coordinates: [76.5912, 30.4845],
    cuisines: ["Punjabi", "Chinese", "North Indian"],
    description: "Old-school dining hall with family-size portions and a busy takeaway counter.",
    rating: 4.0, priceForTwo: 600, prepTimeMins: 30, deliveryFee: 30,
    pools: ["punjabi", "chinese"], cover: "1517248135467-4c7edcad34c4"
  },
  {
    name: "Eagle Motel", slug: "eagle-motel", area: "Rajpura",
    address: "Rajpura-Sirhind Road, Rajpura, Punjab", coordinates: [76.5870, 30.4795],
    cuisines: ["North Indian", "Chicken", "Biryani"],
    description: "Roadside motel restaurant with tandoori chicken and late-night curry plates.",
    rating: 4.1, priceForTwo: 850, prepTimeMins: 35, deliveryFee: 40,
    pools: ["punjabi", "chicken", "biryani"], cover: "1600891964092-4316c288032e"
  },
  {
    name: "Pal Restaurant", slug: "pal-restaurant", area: "Gagan Chowk, Rajpura",
    address: "Gagan Chowk, Rajpura, Punjab", coordinates: [76.5976, 30.4818],
    cuisines: ["North Indian", "Chinese", "Punjabi"],
    description: "Local family favourite for paneer dishes, noodles and celebratory dinners.",
    rating: 4.2, priceForTwo: 700, prepTimeMins: 30, deliveryFee: 25,
    pools: ["punjabi", "chinese"], cover: "1466978913421-dad2ebd01d17"
  },
  {
    name: "Multani Vaishno Dhaba", slug: "multani-vaishno-dhaba", area: "Rajpura",
    address: "Main Bazaar, Rajpura, Punjab", coordinates: [76.5930, 30.4885],
    cuisines: ["Vegetarian", "Punjabi", "Dhaba"],
    description: "Pure-veg dhaba where the dal makhani and stuffed kulchas have regulars lining up.",
    rating: 4.4, priceForTwo: 400, prepTimeMins: 20, deliveryFee: 20,
    pools: ["punjabi", "streetFood", "sides"], vegOnly: true, cover: "1565557623262-b51c2513a641"
  },
  {
    name: "Dara Vaishno Dhabha", slug: "dara-vaishno-dhabha", area: "Rajpura",
    address: "Rajpura, Punjab", coordinates: [76.5900, 30.4810],
    cuisines: ["Vegetarian", "Punjabi", "Dhaba"],
    description: "No-frills vegetarian dhaba serving fresh rotis, paneer and seasonal sabzis.",
    rating: 4.3, priceForTwo: 350, prepTimeMins: 20, deliveryFee: 20,
    pools: ["punjabi", "streetFood", "sides"], vegOnly: true, cover: "1547592180-85f173990554"
  },
  {
    name: "KGN Chicken Corner", slug: "kgn-chicken-corner", area: "Rajpura",
    address: "Rajpura, Punjab", coordinates: [76.5960, 30.4830],
    cuisines: ["Chicken", "Fast Food", "Punjabi"],
    description: "Fried chicken, kebabs and rolls — the after-class protein stop.",
    rating: 4.3, priceForTwo: 550, prepTimeMins: 25, deliveryFee: 25,
    pools: ["chicken", "streetFood", "sides"], cover: "1626082927389-6cd097cdc6ec"
  },
  {
    name: "Bihari Lal Sweets", slug: "bihari-lal-sweets", area: "Rajpura",
    address: "Rajpura, Punjab", coordinates: [76.5955, 30.4855],
    cuisines: ["Sweets", "Bakery", "Snacks"],
    description: "Traditional mithai shop with fresh jalebi, ladoo and everyday bakery favourites.",
    rating: 4.5, priceForTwo: 300, prepTimeMins: 15, deliveryFee: 20,
    pools: ["sweets", "bakery", "streetFood"], vegOnly: true, cover: "1565958011703-44f9829ba187"
  },
  {
    name: "Madrasi Dosa", slug: "madrasi-dosa", area: "Singh Sabha Road, Rajpura",
    address: "Singh Sabha Road, Rajpura, Punjab", coordinates: [76.5970, 30.4860],
    cuisines: ["South Indian", "Vegetarian", "Beverages"],
    description: "Crisp dosas, idli and filter coffee on Singh Sabha Road.",
    rating: 4.4, priceForTwo: 350, prepTimeMins: 20, deliveryFee: 20,
    pools: ["southIndian", "sides"], vegOnly: true, cover: "1626804475297-41608ea09aeb"
  },
  {
    name: "Tummy Station", slug: "tummy-station", area: "Rajpura",
    address: "Rajpura, Punjab", coordinates: [76.6010, 30.4870],
    cuisines: ["Street Food", "Rolls", "Fast Food"],
    description: "Chaap rolls, tikkis and the Rajpura sandwich everyone argues about.",
    rating: 4.2, priceForTwo: 400, prepTimeMins: 20, deliveryFee: 20,
    pools: ["streetFood", "burgers"], cover: "1528735602780-2552fd46c7af"
  },
  {
    name: "The Snacks Nation", slug: "the-snacks-nation", area: "Rajpura",
    address: "Rajpura, Punjab", coordinates: [76.6040, 30.4840],
    cuisines: ["Fast Food", "Snacks", "Burgers"],
    description: "Quick bites, momos and heavy shakes built for group orders.",
    rating: 4.1, priceForTwo: 450, prepTimeMins: 25, deliveryFee: 25,
    pools: ["streetFood", "burgers", "cafe"], cover: "1550547660-d9450f859349"
  },
  {
    name: "Hungry Hub", slug: "hungry-hub", area: "Rajpura",
    address: "Rajpura, Punjab", coordinates: [76.6060, 30.4900],
    cuisines: ["Burgers", "Pizza", "Fast Food"],
    description: "Student-friendly burgers, personal pizzas and combo boxes.",
    rating: 4.2, priceForTwo: 500, prepTimeMins: 25, deliveryFee: 30,
    pools: ["burgers", "pizza", "sides"], cover: "1568901346375-23c9450c58cd"
  },
  {
    name: "Dreamy Beans", slug: "dreamy-beans", area: "Rajpura",
    address: "Rajpura, Punjab", coordinates: [76.5990, 30.4825],
    cuisines: ["Cafe", "Coffee", "Desserts"],
    description: "Aesthetic coffee spot for cheesecake, cold brews and quiet study sessions.",
    rating: 4.6, priceForTwo: 700, prepTimeMins: 20, deliveryFee: 0,
    pools: ["cafe", "bakery", "sweets"], cover: "1495474472287-4d71bcdd2085"
  },
  {
    name: "Caffe 39", slug: "caffe-39", area: "Near Singh Sabha Gurdwara, Rajpura",
    address: "Near Singh Sabha Gurdwara, Rajpura, Punjab", coordinates: [76.5963, 30.4852],
    cuisines: ["Cafe", "Italian", "Pizza"],
    description: "Pizza, pasta and chill hangouts, a short ride from campus.",
    rating: 4.4, priceForTwo: 650, prepTimeMins: 25, deliveryFee: 20,
    pools: ["cafe", "pizza"], cover: "1554118811-1e0d58224f24"
  },
  {
    name: "Aristo Beans Cafe", slug: "aristo-beans-cafe", area: "Gobind Colony, Rajpura",
    address: "Ground Floor, Gobind Colony, Rajpura, Punjab", coordinates: [76.6020, 30.4880],
    cuisines: ["Cafe", "Continental", "Healthy"],
    description: "All-day cafe with chillas, salads, pasta and proper coffee.",
    rating: 4.3, priceForTwo: 800, prepTimeMins: 30, deliveryFee: 0,
    pools: ["cafe", "healthy", "pizza"], cover: "1512621776951-a57141f2eefd"
  },
  {
    name: "AK Bakes 'n' Brews", slug: "ak-bakes-n-brews", area: "Rajpura",
    address: "Rajpura, Punjab", coordinates: [76.5935, 30.4865],
    cuisines: ["Bakery", "Cafe", "Desserts"],
    description: "Fresh bakes, cakes and coffee at very reasonable prices.",
    rating: 4.5, priceForTwo: 450, prepTimeMins: 20, deliveryFee: 20,
    pools: ["bakery", "cafe", "sweets"], cover: "1551024506-0bccd828d307"
  },
  {
    name: "Eat Sleep Repeat", slug: "eat-sleep-repeat", area: "Rajpura",
    address: "Rajpura, Punjab", coordinates: [76.6005, 30.4832],
    cuisines: ["Cafe", "Fast Food", "Burgers"],
    description: "Chill cafe with burgers, fries and a menu made for sharing.",
    rating: 4.2, priceForTwo: 600, prepTimeMins: 25, deliveryFee: 30,
    pools: ["cafe", "burgers", "pizza"], cover: "1517248135467-4c7edcad34c4"
  },
  {
    name: "The Mixing Bowl", slug: "the-mixing-bowl", area: "Rajpura",
    address: "Rajpura, Punjab", coordinates: [76.5988, 30.4878],
    cuisines: ["Cafe", "Bakery", "Desserts"],
    description: "Cosy bakery-cafe with brownies, cinnamon rolls and breakfast plates.",
    rating: 4.4, priceForTwo: 550, prepTimeMins: 20, deliveryFee: 20,
    pools: ["cafe", "bakery", "sweets"], cover: "1466978913421-dad2ebd01d17"
  },
  {
    name: "Pizza I Land", slug: "pizza-i-land", area: "Rajpura",
    address: "Rajpura, Punjab", coordinates: [76.5950, 30.4805],
    cuisines: ["Pizza", "Fast Food", "Italian"],
    description: "Neighbourhood pizza corner with generous cheese and quick delivery.",
    rating: 4.1, priceForTwo: 500, prepTimeMins: 25, deliveryFee: 25,
    pools: ["pizza", "sides"], cover: "1513104890138-7c749659a591"
  },
  {
    name: "La Pino'z Pizza", slug: "la-pinoz-pizza", area: "Near Tahli Chowk, Rajpura",
    address: "Rajpura-Patiala Road, near Tahli Chowk, Rajpura, Punjab", coordinates: [76.5850, 30.4770],
    cuisines: ["Pizza", "Fast Food", "Italian"],
    description: "Big-slice pizzas and cheesy sides, a Rajpura favourite.",
    rating: 4.3, priceForTwo: 600, prepTimeMins: 20, deliveryFee: 25,
    pools: ["pizza", "sides", "beverages"], cover: "1565299624946-b28f40a0ae38"
  },
  {
    name: "Domino's Pizza", slug: "dominos-pizza", area: "Rajpura",
    address: "Rajpura, Punjab", coordinates: [76.5918, 30.4828],
    cuisines: ["Pizza", "Fast Food"],
    description: "The reliable pizza chain for late-night study groups and quick lunches.",
    rating: 4.4, priceForTwo: 500, prepTimeMins: 20, deliveryFee: 25,
    pools: ["pizza", "sides"], cover: "1513104890138-7c749659a591"
  },
  {
    name: "McDonald's", slug: "mcdonalds-rajpura", area: "Rajpura",
    address: "Rajpura, Punjab", coordinates: [76.5895, 30.4842],
    cuisines: ["Burgers", "Fast Food", "Beverages"],
    description: "Burgers, fries and shakes for the days when you need the classic.",
    rating: 4.2, priceForTwo: 450, prepTimeMins: 15, deliveryFee: 20,
    pools: ["burgers", "sides", "beverages"], cover: "1571091718767-18b5b1457add"
  },
  {
    name: "Burger King", slug: "burger-king-rajpura", area: "Rajpura",
    address: "Rajpura, Punjab", coordinates: [76.5888, 30.4838],
    cuisines: ["Burgers", "Fast Food", "Beverages"],
    description: "Flame-grilled burgers and value combos around the clock.",
    rating: 4.1, priceForTwo: 450, prepTimeMins: 20, deliveryFee: 25,
    pools: ["burgers", "sides"], cover: "1550547660-d9450f859349"
  },
  {
    name: "Gala Restaurant", slug: "gala-restaurant", area: "Rajpura",
    address: "Rajpura, Punjab", coordinates: [76.5975, 30.4895],
    cuisines: ["North Indian", "Chinese", "Punjabi"],
    description: "Family dining room with classic curries, tandoor breads and Chinese starters.",
    rating: 4.0, priceForTwo: 700, prepTimeMins: 30, deliveryFee: 30,
    pools: ["punjabi", "chinese"], cover: "1555396273-367ea4eb4db5"
  }
];

const roundPrice = (value) => Math.max(19, Math.round(value / 10) * 10 - 1);

function buildMenu(spec, index) {
  const target = 20 + ((index * 7) % 11);
  const poolNames = [...new Set([...spec.pools, "beverages", "desserts"])];
  const poolItems = poolNames.map((name) => (pools[name] ?? []).filter((item) => !spec.vegOnly || item.isVeg));
  const chosen = new Map();
  const multiplier = Math.min(1.35, Math.max(0.85, spec.priceForTwo / 850));
  let round = 0;

  while (chosen.size < target && round < 30) {
    for (const items of poolItems) {
      if (chosen.size >= target) break;
      for (let step = 0; step < items.length; step += 1) {
        const item = items[(index + round * 3 + step) % items.length];
        if (chosen.has(item.name)) continue;
        chosen.set(item.name, item);
        break;
      }
    }
    round += 1;
  }

  return [...chosen.values()].slice(0, target).map((item) => ({
    name: item.name,
    description: item.description,
    price: roundPrice(item.price * multiplier),
    category: item.category,
    image: dishImage(item.name, item.category),
    isVeg: item.isVeg,
    isAvailable: true
  }));
}

async function seedDemoUser({ name, email, role }) {
  const password = randomBytes(18).toString("base64url");
  const user = await User.findOneAndUpdate(
    { email, role },
    { $set: { name, email, role, isActive: true, passwordHash: await hashPassword(password) } },
    { new: true, upsert: true, setDefaultsOnInsert: true, runValidators: true }
  );
  return { user, password };
}

await connectDatabase();
try {
  const seededSpecs = restaurantSpecs.slice(0, 12);
  const [customer, partner] = await Promise.all([
    seedDemoUser({ name: "Nibble Demo Customer", email: "customer@nibble.test", role: "customer" }),
    seedDemoUser({ name: "Nibble Demo Partner", email: "partner@nibble.test", role: "partner" })
  ]);
  await User.updateOne(
    { _id: partner.user._id },
    { $set: { "partnerProfile.verificationStatus": "verified", "partnerProfile.status": "offline", "partnerProfile.shiftStartedAt": null } }
  );
  const ownerAccounts = await Promise.all(seededSpecs.map((spec, index) =>
    seedDemoUser({
      name: `${spec.name} Owner`,
      email: `owner${String(index + 1).padStart(2, "0")}@nibble.test`,
      role: "restaurant"
    })
  ));

  const restaurants = [];
  for (const [index, spec] of seededSpecs.entries()) {
    const restaurant = await Restaurant.findOneAndUpdate(
      { ownerId: ownerAccounts[index].user._id },
      {
        $set: {
          name: spec.name,
          slug: `nibble-demo-${spec.slug}`,
          description: spec.description,
          cuisines: spec.cuisines,
          location: { type: "Point", coordinates: spec.coordinates },
          address: spec.address,
          coverImage: photo(spec.cover),
          rating: spec.rating,
          priceForTwo: spec.priceForTwo,
          prepTimeMins: spec.prepTimeMins,
          deliveryFee: spec.deliveryFee,
          isOpen: true
        }
      },
      { new: true, upsert: true, setDefaultsOnInsert: true, runValidators: true }
    );
    restaurants.push(restaurant);
  }

  await User.bulkWrite(ownerAccounts.map(({ user }, index) => ({
    updateOne: {
      filter: { _id: user._id },
      update: { $set: { restaurantId: restaurants[index]._id } }
    }
  })));

  const menuByRestaurant = restaurants.map((restaurant, index) =>
    buildMenu(seededSpecs[index], index).map((item) => ({ ...item, restaurantId: restaurant._id }))
  );
  if (menuByRestaurant.some((items) => items.length < 20)) {
    throw new Error("Every demo restaurant must have at least 20 menu items.");
  }

  const restaurantIds = restaurants.map((restaurant) => restaurant._id);
  await Promise.all([
    MenuItem.deleteMany({ restaurantId: { $in: restaurantIds } }),
    Cart.deleteMany({ restaurantId: { $in: restaurantIds } })
  ]);
  await MenuItem.insertMany(menuByRestaurant.flat());

  const credentials = [
    "Nibble demo login credentials",
    "Local development only. These randomly generated passwords rotate every time `npm run seed` runs.",
    "Do not use these accounts in production.",
    "",
    "Customer",
    `Email: customer@nibble.test`,
    `Password: ${customer.password}`,
    "",
    "Delivery partner",
    `Email: partner@nibble.test`,
    `Password: ${partner.password}`,
    "",
    "Restaurant owners"
  ];
  ownerAccounts.forEach(({ password }, index) => {
    credentials.push(
      `${seededSpecs[index].name}`,
      `Email: owner${String(index + 1).padStart(2, "0")}@nibble.test`,
      `Password: ${password}`,
      ""
    );
  });
  const credentialsPath = fileURLToPath(new URL("../demo-credentials.txt", import.meta.url));
  writeFileSync(credentialsPath, `${credentials.join("\n")}\n`, { encoding: "utf8", mode: 0o600 });

  const menuCounts = menuByRestaurant.map((items) => items.length);
  console.log("Demo seed complete:");
  console.log(`  ${restaurants.length} restaurants around Chitkara University, Rajpura`);
  console.log(`  ${menuByRestaurant.flat().length} menu items (${Math.min(...menuCounts)}-${Math.max(...menuCounts)} per restaurant)`);
  console.log("  Added 1 customer, 1 delivery partner, and 12 restaurant-owner logins.");
  console.log("  Other users, orders, and restaurants were preserved.");
  console.log("  Credentials written to demo-credentials.txt (ignored by git).");
} finally {
  await mongoose.disconnect();
}
