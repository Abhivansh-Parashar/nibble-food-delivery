export function calculateAmounts(items, restaurant, discount = 0) {
  const itemTotal = items.reduce((sum, item) => {
    const addOnsTotal = (item.addOns ?? []).reduce((addOnSum, addOn) => addOnSum + addOn.price, 0);
    return sum + (item.unitPrice + addOnsTotal) * item.quantity;
  }, 0);
  const deliveryFee = restaurant.deliveryFee;
  const taxes = Math.round(itemTotal * 0.05 * 100) / 100;
  const safeDiscount = Math.min(Math.max(discount, 0), itemTotal + taxes + deliveryFee);
  return { itemTotal, deliveryFee, taxes, discount: safeDiscount, grandTotal: itemTotal + deliveryFee + taxes - safeDiscount };
}
