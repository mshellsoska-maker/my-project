/** Display names for catalog ids (ru translations; English is derived from the id). */
import i18n from './i18n';

const RU: Record<string, string> = {
  // buildings
  skyscraper: 'Небоскрёб', sky_residence: 'Жилой небоскрёб', villa: 'Вилла', ferris_wheel: 'Колесо обозрения', carousel: 'Карусель', roller_coaster: 'Американские горки',
  city_hall: 'Мэрия', bank: 'Банк', job_center: 'Центр занятости', business_tower: 'Бизнес-центр', org_hq: 'Штаб-квартира', clothing_store: 'Магазин одежды', grocery: 'Продуктовый', home_store: 'Товары для дома', market: 'Рынок', warehouse: 'Склад', factory: 'Фабрика', construction_center: 'Стройцентр', bus_station: 'Автовокзал', car_dealer: 'Автосалон', cafe: 'Кафе', community_center: 'Дом культуры', greenhouse: 'Теплица', apartment_sys: 'Жилой дом', tower_res: 'Жилая башня', house_sys: 'Дом', house: 'Дом', cottage: 'Коттедж', apartment_block: 'Многоквартирный дом', tower_block: 'Башня', shop: 'Магазин', cafe_player: 'Кафе', office: 'Офис', sawmill: 'Лесопилка', stoneworks: 'Камнеобработка', metalworks: 'Металлообработка', mill: 'Мельница', bakery: 'Пекарня', textile_mill: 'Текстильная фабрика', tailor: 'Ателье', furniture_workshop: 'Мебельная мастерская', farm: 'Ферма', lumber_camp: 'Лесозаготовка', quarry: 'Карьер', warehouse_small: 'Малый склад', garden: 'Сад', fountain_plaza: 'Площадь с фонтаном', monument: 'Монумент',
  // professions
  courier: 'Курьер', seller: 'Продавец', warehouse_worker: 'Кладовщик', farmer: 'Фермер', factory_worker: 'Рабочий', builder: 'Строитель', driver: 'Водитель', engineer: 'Инженер', architect: 'Архитектор', designer: 'Дизайнер', entrepreneur: 'Предприниматель', banker: 'Банкир', programmer: 'Программист', chef: 'Повар', manager: 'Менеджер', urban_planner: 'Градостроитель', mechanic: 'Механик', logistician: 'Логист', accountant: 'Бухгалтер', project_manager: 'Руководитель проектов',
  // items
  wood: 'Древесина', stone: 'Камень', metal: 'Металл', grain: 'Зерно', cotton: 'Хлопок', planks: 'Доски', stone_blocks: 'Каменные блоки', parts: 'Детали', flour: 'Мука', fabric: 'Ткань', bread: 'Хлеб', coffee: 'Кофе', sandwich: 'Сэндвич', garment: 'Одежда', toolkit: 'Набор инструментов', pc: 'PC', energy_cell: 'Энергоячейка', token_speedup: 'Ускоритель', badge_supporter: 'Значок поддержки',
  cat_material: 'Материалы', cat_food: 'Еда', cat_clothing: 'Одежда', cat_furniture: 'Мебель', cat_decoration: 'Декор', cat_vehicle: 'Транспорт', cat_tool: 'Инструменты', cat_collectible: 'Коллекция',
};

/** English names that the id does not spell well. */
const EN: Record<string, string> = { org_hq: 'Headquarters' };

const human = (id: string) => id.replace(/^(cat|clothing|reward|furniture|decor|vehicle|badge|seasonal|collectible)_/, '').replace(/_(sys|res|player)$/, '').replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase());

export function nameOf(id: string): string {
  if (i18n.language === 'ru' && RU[id]) return RU[id]!;
  return EN[id] ?? human(id);
}
