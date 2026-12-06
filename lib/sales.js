// 매출 원장: app:sales:<날짜> (hash, 키=주문id) + app:sales:dates (set)
const C = require('./core');

async function addToSales(order) {
  const date = order.saleDate || C.kstDateStr(order.completedAt || Date.now());
  const rec = {
    id: order.id, number: order.number, bell: order.bell, items: order.items, total: order.total,
    cash: !!order.cash, coupon: !!order.coupon, createdAt: order.createdAt,
    completedAt: order.completedAt || Date.now(), saleDate: date
  };
  await C.db().hset(C.K.sales(date), { [order.id]: JSON.stringify(rec) });
  await C.db().sadd(C.K.salesDates, date);
  return date;
}
async function removeFromSales(order) {
  if (!order.saleDate) return;
  await C.db().hdel(C.K.sales(order.saleDate), order.id);
  const left = await C.db().hlen(C.K.sales(order.saleDate));
  if (!left) await C.db().srem(C.K.salesDates, order.saleDate);
}
module.exports = { addToSales, removeFromSales };
