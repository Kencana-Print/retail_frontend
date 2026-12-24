<script setup lang="ts">
import { ref, reactive, computed, watch, onMounted, onUnmounted } from "vue";
import { useRoute, useRouter } from "vue-router";
import api from "@/services/api";
import LogoKaosan from "@/assets/logo.png";
import SiteFooter from "@/components/SiteFooter.vue";
import ProductPlaceholder from "@/components/ProductPlaceholder.vue";
import EmptyShelf from "@/components/EmptyShelf.vue";
import { MAX_QTY, useCartStore, type CartLineInput } from "@/stores/cartStore";
import { PREMIUM_FABRICS } from "@/data/premiumFabrics";

import "@fontsource-variable/cormorant";
import "@fontsource-variable/cormorant/wght-italic.css";
import "@fontsource-variable/jost";

interface StoreItem {
  kode: string;
  nama: string;
  lat: number | null;
  lng: number | null;
}
interface StokRow {
  kode: string;
  jenis_kain: string;
  jenis_kaos: string;
  lengan: string;
  ktg?: string;
  nama: string;
  ukuran: string;
  harga: number;
  stok: number;
  total_terjual: number;
  gambar_url?: string | null;
  urutan?: number;
  galeri?: { url: string; index: number }[] | string | null;
  harga_promo?: number | null;
}
interface SizeStock {
  ukuran: string;
  harga: number;
  stok: number;
  hargaPromo: number | null;
}
interface Product {
  kode: string;
  nama: string;
  kategori: string;
  lengan: string;
  hargaMin: number;
  hargaMax: number;
  totalStok: number;
  terjual: number;
  urutan: number;
  gambar: string | null;
  galeri: { url: string; index: number }[];
  promoMin: number;
  promoMax: number;
  promoPersen: number;
  sizes: SizeStock[];
}

const route = useRoute();
const router = useRouter();
const ROUTE_NAME = "Stok Toko";
const LOW_TOTAL = 5;
const LOW_SIZE = 3;
// Keranjang hanya aktif di build katalog (subdomain), bukan di tracking/kiosk
const cartAktif = import.meta.env.VITE_APP_MODE === "KATALOG";
const cart = useCartStore();
const homePath = cartAktif ? "/" : "/tracking";

// --- Mode Premium: datang dari halaman Premium Collection ---
const fromPremium = computed(() => route.query.from === "premium");
watch(fromPremium, (v) => document.documentElement.classList.toggle("theme-premium", v), {
  immediate: true,
});
// Kain yang dipilih di halaman Premium (bisa kosong bila id tidak dikenal)
const premiumKain = computed(
  () => (fromPremium.value && PREMIUM_FABRICS.find((f) => f.id === route.query.kain)) || null
);
// Cocokkan nama produk ke kain premium (kata kunci terpanjang menang), sama dengan KatalogView
const premiumFabricOf = (namaUp: string): string | null => {
  let best: string | null = null;
  let bestLen = 0;
  for (const f of PREMIUM_FABRICS) {
    for (const k of f.kata) {
      const key = k.toUpperCase();
      if (namaUp.includes(key) && key.length > bestLen) {
        best = f.nama;
        bestLen = key.length;
      }
    }
  }
  return best;
};
const premiumOrder = (nama: string) => PREMIUM_FABRICS.findIndex((f) => f.nama === nama);

const rp = (n: number) => `Rp ${new Intl.NumberFormat("id-ID").format(Number(n) || 0)}`;
const formatHarga = (min: number, max: number) => {
  if (!max || max <= 0) return null;
  return min === max ? rp(min) : `${rp(min)} - ${new Intl.NumberFormat("id-ID").format(max)}`;
};

// --- Fase dari URL ---
const tokoParam = computed(() => (route.params.toko as string) || "");
const kategoriParam = computed(() => (route.params.kategori as string) || "");
const phase = computed<"store" | "category" | "products">(() =>
  !tokoParam.value ? "store" : !kategoriParam.value ? "category" : "products"
);
const selectedKategori = computed(() =>
  kategoriParam.value === "semua" ? "ALL" : kategoriParam.value
);

// --- Daftar toko ---
const stores = ref<StoreItem[]>([]);
const isLoadingStores = ref(true);
const storeError = ref(false);
const currentStore = computed(() => stores.value.find((s) => s.kode === tokoParam.value) || null);

const fetchStores = async () => {
  isLoadingStores.value = true;
  storeError.value = false;
  try {
    const { data } = await api.get<StoreItem[]>("/so/public/stores");
    stores.value = data;
  } catch {
    storeError.value = true;
  } finally {
    isLoadingStores.value = false;
  }
};

const storeQuery = ref("");
const storesShown = computed(() => {
  const q = storeQuery.value.trim().toLowerCase();
  return q ? stores.value.filter((s) => s.nama.toLowerCase().includes(q)) : stores.value;
});

// --- Data stok (cache per toko, 5 menit) ---
const cache = new Map<string, { rows: StokRow[]; at: number }>();
const inflight = new Map<string, Promise<StokRow[]>>();
const CACHE_MS = 5 * 60_000;
const rows = ref<StokRow[]>([]);
const isLoading = ref(false);
const hasError = ref(false);

// Satu request per toko, dibagi bersama antara prefetch dan loadStok
const fetchRows = (kode: string): Promise<StokRow[]> => {
  const pending = inflight.get(kode);
  if (pending) return pending;
  const p = api
    .get<StokRow[]>("/so/public/cek-stok", { params: { cabang: kode, q: "" } })
    .then(({ data }) => {
      cache.set(kode, { rows: data, at: Date.now() });
      return data;
    })
    .finally(() => inflight.delete(kode));
  inflight.set(kode, p);
  return p;
};

// Dipanggil saat kursor/jari menyentuh baris store, supaya data sudah jalan sebelum diklik
const prefetchStok = (kode: string) => {
  const c = cache.get(kode);
  if (c && Date.now() - c.at < CACHE_MS) return;
  fetchRows(kode).catch(() => undefined);
};

// --- Store terdekat (lokasi dibaca di perangkat, tidak dikirim ke server) ---
const NEAR_MAX_KM = 5;
const NEAR_SHOW = 3;

type GeoState = "idle" | "locating" | "ready" | "coarse" | "denied" | "failed" | "unsupported";
interface NearStore extends StoreItem {
  km: number;
}

const geo = ref<GeoState>("idle");
const myPos = ref<{ lat: number; lng: number } | null>(null);

const toRad = (d: number) => (d * Math.PI) / 180;
const distanceKm = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) => {
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.min(1, Math.sqrt(h)));
};
const formatJarak = (km: number) =>
  km < 1
    ? `${Math.max(50, Math.round((km * 1000) / 50) * 50)} m`
    : `${km.toFixed(1).replace(".", ",")} km`;

// Fitur hanya tampil bila minimal satu store punya koordinat
const adaKoordinat = computed(() => stores.value.some((s) => s.lat !== null && s.lng !== null));

const nearby = computed<NearStore[]>(() => {
  const me = myPos.value;
  if (!me) return [];
  return stores.value
    .filter((s): s is StoreItem & { lat: number; lng: number } => s.lat !== null && s.lng !== null)
    .map((s) => ({ ...s, km: distanceKm(me, { lat: s.lat, lng: s.lng }) }))
    .filter((s) => s.km <= NEAR_MAX_KM)
    .sort((a, b) => a.km - b.km)
    .slice(0, NEAR_SHOW);
});

const pesanGeo = computed(() => {
  if (geo.value === "coarse")
    return "Lokasimu terbaca kurang akurat, jadi store terdekat belum bisa ditentukan. Pilih dari daftar di bawah.";
  if (geo.value === "denied")
    return "Akses lokasi tidak diizinkan. Pilih store dari daftar di bawah.";
  return "Lokasi belum bisa dibaca. Pilih store dari daftar di bawah, atau coba lagi.";
});

const locate = () => {
  if (!("geolocation" in navigator)) {
    geo.value = "unsupported";
    return;
  }
  geo.value = "locating";
  navigator.geolocation.getCurrentPosition(
    (p) => {
      // Radius ketidakpastian lebih besar dari radius pencarian: hasilnya tidak bermakna
      if (p.coords.accuracy > NEAR_MAX_KM * 1000) {
        geo.value = "coarse";
        return;
      }
      myPos.value = { lat: p.coords.latitude, lng: p.coords.longitude };
      geo.value = "ready";
    },
    (err) => {
      geo.value = err.code === err.PERMISSION_DENIED ? "denied" : "failed";
    },
    { enableHighAccuracy: false, timeout: 10_000, maximumAge: 5 * 60_000 }
  );
};

// Izin sudah pernah diberikan: langsung hitung tanpa menunggu klik. Jangan pernah memunculkan dialog sendiri.
const initGeo = async () => {
  if (!("geolocation" in navigator)) {
    geo.value = "unsupported";
    return;
  }
  try {
    const st = await navigator.permissions.query({ name: "geolocation" });
    if (st.state === "granted") locate();
    else if (st.state === "denied") geo.value = "denied";
  } catch {
    // Permissions API tidak tersedia: tunggu tombol
  }
};

watch(
  phase,
  (v) => {
    if (v === "store" && geo.value === "idle") initGeo();
  },
  { immediate: true }
);
// Store terdekat paling mungkin dipilih: panaskan datanya
watch(nearby, (n) => {
  if (n[0]) prefetchStok(n[0].kode);
});

const loadStok = async (kode: string, force = false) => {
  const c = cache.get(kode);
  if (c && !force && Date.now() - c.at < CACHE_MS) {
    rows.value = c.rows;
    hasError.value = false;
    isLoading.value = false;
    return;
  }
  isLoading.value = true;
  hasError.value = false;
  rows.value = [];
  try {
    const data = await fetchRows(kode);
    if (tokoParam.value === kode) rows.value = data;
  } catch {
    if (tokoParam.value === kode) hasError.value = true;
  } finally {
    if (tokoParam.value === kode) isLoading.value = false;
  }
};

const sizeRank = (size: string) => {
  const s = (size || "").toUpperCase().trim();
  const ranks: Record<string, number> = {
    XS: 1,
    SS: 2,
    S: 3,
    M: 4,
    L: 5,
    XL: 6,
    XXL: 7,
    "2XL": 7,
    "3XL": 8,
    "4XL": 9,
    "5XL": 10,
  };
  if (ranks[s]) return ranks[s];
  const n = parseInt(s);
  return isNaN(n) ? 999 : 20 + n;
};

const products = computed<Product[]>(() => {
  const map = new Map<string, Product>();
  rows.value.forEach((r) => {
    let p = map.get(r.kode);
    if (!p) {
      let galeri: { url: string; index: number }[] = [];
      try {
        galeri = r.galeri ? (typeof r.galeri === "string" ? JSON.parse(r.galeri) : r.galeri) : [];
      } catch {
        galeri = [];
      }
      let kategori = (r.jenis_kain || "").trim() || "LAIN-LAIN";
      const namaUp = (r.nama || "").toUpperCase();
      const kaosUp = (r.jenis_kaos || "").toUpperCase();
      if ((r.ktg || "").trim().toUpperCase() === "KIDDIFY") kategori = "KIDDIFY";
      else if (namaUp.includes("ANAK") || kaosUp.includes("ANAK") || namaUp.includes("KIDS"))
        kategori = "KAOS ANAK";
      else if (namaUp.includes("TUNIK") || kaosUp.includes("TUNIK")) kategori = "TUNIK";
      if (fromPremium.value) kategori = premiumFabricOf(namaUp) ?? "";

      p = {
        kode: r.kode,
        nama: r.nama,
        kategori,
        lengan: (r.lengan || "").toUpperCase(),
        hargaMin: 0,
        hargaMax: 0,
        totalStok: 0,
        terjual: 0,
        urutan: r.urutan || 9999,
        gambar: galeri.length ? galeri[0].url : r.gambar_url ?? null,
        galeri,
        promoMin: 0,
        promoMax: 0,
        promoPersen: 0,
        sizes: [],
      };
      map.set(r.kode, p);
    }
    const stok = Math.max(0, Number(r.stok) || 0);
    p.sizes.push({
      ukuran: r.ukuran,
      harga: Number(r.harga) || 0,
      hargaPromo: r.harga_promo ? Number(r.harga_promo) : null,
      stok,
    });
    p.totalStok += stok;
    p.terjual += Number(r.total_terjual) || 0;
  });
  map.forEach((p) => {
    p.sizes.sort((a, b) => sizeRank(a.ukuran) - sizeRank(b.ukuran));
    const prices = p.sizes.map((s) => s.harga).filter((h) => h > 0);
    p.hargaMin = prices.length ? Math.min(...prices) : 0;
    p.hargaMax = prices.length ? Math.max(...prices) : 0;
    const akhir = p.sizes.map((s) => s.hargaPromo ?? s.harga).filter((h) => h > 0);
    const persen = p.sizes
      .filter((s) => s.hargaPromo && s.harga > 0)
      .map((s) => Math.round((1 - (s.hargaPromo as number) / s.harga) * 100));
    p.promoPersen = persen.length ? Math.max(...persen) : 0;
    p.promoMin = akhir.length ? Math.min(...akhir) : 0;
    p.promoMax = akhir.length ? Math.max(...akhir) : 0;
  });
  return [...map.values()].filter((p) => !fromPremium.value || p.kategori);
});

const kategoriList = computed(() => {
  const count: Record<string, number> = {};
  const cover: Record<string, string> = {};
  products.value.forEach((p) => {
    count[p.kategori] = (count[p.kategori] || 0) + 1;
    if (!cover[p.kategori] && p.gambar) cover[p.kategori] = p.gambar;
  });
  return Object.keys(count)
    .sort((a, b) => {
      if (fromPremium.value) return premiumOrder(a) - premiumOrder(b);
      if (a === "LAIN-LAIN") return 1;
      if (b === "LAIN-LAIN") return -1;
      return count[b] - count[a];
    })
    .map((nama) => ({ nama, jumlah: count[nama], cover: cover[nama] || null }));
});

// --- Filter ---
const lengan = ref("SEMUA");
const search = ref("");
const lenganOptions = [
  { label: "Semua", value: "SEMUA" },
  { label: "Pendek", value: "PENDEK" },
  { label: "Panjang", value: "PANJANG" },
];

const filtered = computed(() => {
  let data = [...products.value];
  if (selectedKategori.value !== "ALL")
    data = data.filter((p) => p.kategori === selectedKategori.value);
  if (lengan.value !== "SEMUA") data = data.filter((p) => p.lengan.includes(lengan.value));
  const q = search.value.trim().toLowerCase();
  if (q)
    data = data.filter((p) => p.nama.toLowerCase().includes(q) || p.kode.toLowerCase().includes(q));
  return data.sort(
    (a, b) =>
      Number(!a.gambar) - Number(!b.gambar) ||
      a.urutan - b.urutan ||
      b.terjual - a.terjual ||
      a.nama.localeCompare(b.nama)
  );
});

// Premium: kain yang dipilih tidak ada di store ini (bukan karena pencarian/filter)
const kosongPremium = computed(
  () => fromPremium.value && !search.value.trim() && lengan.value === "SEMUA"
);

// --- Load more ---
const displayCount = ref(20);
const visible = computed(() => filtered.value.slice(0, displayCount.value));
const sentinel = ref<HTMLElement | null>(null);
let observer: IntersectionObserver | null = null;
const setSentinel = (el: unknown) => {
  sentinel.value = (el as HTMLElement) || null;
  if (!el) return;
  observer ??= new IntersectionObserver(
    (e) => {
      if (e[0].isIntersecting && displayCount.value < filtered.value.length)
        displayCount.value += 20;
    },
    { rootMargin: "300px" }
  );
  observer.disconnect();
  observer.observe(el as Element);
};
watch([filtered], () => (displayCount.value = 20));

// --- Status stok ---
const totalState = (n: number) => (n <= 0 ? "out" : n <= LOW_TOTAL ? "low" : "ok");
const sizeState = (n: number) => (n <= 0 ? "out" : n <= LOW_SIZE ? "low" : "ok");
const sizeLabel = (n: number) => (n <= 0 ? "Habis" : n <= LOW_SIZE ? `Sisa ${n}` : `${n} pcs`);
// Kartu hanya menampilkan status kasar; angka per ukuran baru muncul saat disorot, difokus, atau diketuk
const totalLabel = (n: number) =>
  n <= 0 ? "Habis" : n <= LOW_TOTAL ? "Stok terbatas" : "Tersedia";
const ukuranTerbuka = ref<string | null>(null);
const toggleUkuran = (u: string) => (ukuranTerbuka.value = ukuranTerbuka.value === u ? null : u);

// --- Gambar ---
const imgFailed = reactive<Record<string, boolean>>({});
const onImgLoad = (e: Event) => (e.target as HTMLImageElement).classList.add("is-loaded");

// --- Navigasi ---
const pilihStore = (kode: string) => {
  const kain = premiumKain.value;
  router.push({
    name: ROUTE_NAME,
    params: kain ? { toko: kode, kategori: kain.nama } : { toko: kode },
    query: route.query,
  });
};
const pilihKategori = (nama: string) => {
  const kain = PREMIUM_FABRICS.find((f) => f.nama === nama);
  router.push({
    name: ROUTE_NAME,
    params: { toko: tokoParam.value, kategori: nama === "ALL" ? "semua" : nama },
    query: fromPremium.value && kain ? { ...route.query, kain: kain.id } : route.query,
  });
};
const goBack = () => {
  if (phase.value === "products")
    router.push({ name: ROUTE_NAME, params: { toko: tokoParam.value }, query: route.query });
  else if (phase.value === "category") router.push({ name: ROUTE_NAME, query: route.query });
  else if (fromPremium.value)
    router.push({ path: "/kiosk/premium", query: { kain: route.query.kain } });
  else router.push(homePath);
};

const headerTitle = computed(() =>
  phase.value === "store"
    ? fromPremium.value
      ? "Premium Collection"
      : "Cek Stok Store"
    : currentStore.value?.nama || tokoParam.value
);
const headerSub = computed(() =>
  phase.value === "store"
    ? "Pilih store"
    : phase.value === "category"
    ? fromPremium.value
      ? "Pilih kain premium"
      : "Pilih jenis kain"
    : selectedKategori.value === "ALL"
    ? fromPremium.value
      ? "Semua kain premium"
      : "Semua kategori"
    : selectedKategori.value
);

// --- Detail ---
const detailVisible = ref(false);
const selectedKode = ref<string | null>(null);
const selected = computed(() => products.value.find((p) => p.kode === selectedKode.value) ?? null);
const openDetail = (p: Product) => {
  selectedKode.value = p.kode;
  ukuranTerbuka.value = null;
  detailVisible.value = true;
};
const detailImages = computed<string[]>(() => {
  const s = selected.value;
  if (!s) return [];
  return s.galeri.length ? s.galeri.map((g) => g.url) : s.gambar ? [s.gambar] : [];
});
const selectedHarga = computed(() =>
  selected.value ? formatHarga(selected.value.hargaMin, selected.value.hargaMax) : null
);
const selectedPromoHarga = computed(() =>
  selected.value && selected.value.promoPersen > 0
    ? formatHarga(selected.value.promoMin, selected.value.promoMax)
    : null
);

watch(detailVisible, (v) => (document.documentElement.style.overflow = v ? "hidden" : ""));
const onKey = (e: KeyboardEvent) => {
  if (e.key === "Escape" && detailVisible.value) detailVisible.value = false;
};

// --- Keranjang ---
// Satu keranjang = satu store. Bila user menambah dari store lain, tanyakan dulu.
const bentrok = ref<{ toko: StoreItem; line: CartLineInput } | null>(null);

const bisaTambah = (kode: string, s: SizeStock) =>
  s.harga > 0 && cart.qtyOf(kode, s.ukuran) < MAX_QTY;

const tambahKeranjang = (p: Product, s: SizeStock) => {
  const toko = currentStore.value;
  if (!toko) return;
  const line: CartLineInput = {
    kode: p.kode,
    ukuran: s.ukuran,
    nama: p.nama,
    gambar: p.gambar,
    harga: s.harga,
    hargaPromo: s.hargaPromo,
    stok: s.stok,
  };
  if (cart.add(toko, line) === "beda-toko") bentrok.value = { toko, line };
};

const kosongkanLaluTambah = () => {
  const b = bentrok.value;
  if (!b) return;
  cart.kosongkan();
  cart.add(b.toko, b.line);
  bentrok.value = null;
};

// --- Sinkron dengan route ---
watch(
  tokoParam,
  (kode) => {
    search.value = "";
    lengan.value = "SEMUA";
    if (kode) loadStok(kode);
    else rows.value = [];
  },
  { immediate: true }
);
watch([phase, kategoriParam], () => {
  search.value = "";
  displayCount.value = 20;
  window.scrollTo({ top: 0 });
});
// Toko tidak dikenal -> kembali ke daftar toko
watch([stores, tokoParam], () => {
  if (isLoadingStores.value || !tokoParam.value) return;
  if (!stores.value.some((s) => s.kode === tokoParam.value))
    router.replace({ name: ROUTE_NAME, query: route.query });
});

onMounted(() => {
  document.title = "Cek Stok Store - Kaosan";
  fetchStores();
  window.addEventListener("keydown", onKey);
});
onUnmounted(() => {
  observer?.disconnect();
  window.removeEventListener("keydown", onKey);
  document.documentElement.style.overflow = "";
  document.documentElement.classList.remove("theme-premium");
});
</script>

<template>
  <div class="k-page" :class="{ 'k-page--premium': fromPremium }">
    <header class="k-header">
      <v-btn icon variant="text" size="small" aria-label="Kembali" @click="goBack">
        <v-icon>mdi-arrow-left</v-icon>
      </v-btn>
      <div class="k-header-title">
        <div class="k-title">{{ headerTitle }}</div>
        <div class="k-sub">{{ headerSub }}</div>
      </div>
      <v-spacer />
      <router-link :to="homePath" class="k-home-link">
        <img :src="LogoKaosan" height="28" alt="Kaosan" />
      </router-link>
    </header>

    <!-- ============ PILIH TOKO ============ -->
    <template v-if="phase === 'store'">
      <section class="sx-hero" aria-labelledby="sx-judul">
        <div class="sx-hero-in">
          <h1 id="sx-judul" class="sx-judul">
            {{ fromPremium ? "Pilih store untuk koleksi premium" : "Mau cek stok di store mana?" }}
          </h1>
          <p class="sx-lead">
            {{
              fromPremium
                ? "Yang tampil hanya kain premium yang tersedia di store itu."
                : "Pilih store untuk melihat model, ukuran, dan sisa stoknya."
            }}
          </p>
        </div>
      </section>

      <main class="k-container sx-main">
        <div v-if="isLoadingStores" class="sx-list" aria-hidden="true">
          <div v-for="n in 9" :key="n" class="k-skel sx-skel"></div>
        </div>

        <EmptyShelf
          v-else-if="storeError"
          :dark="fromPremium"
          eyebrow="Koneksi terputus"
          title="Daftar store belum bisa dimuat"
          text="Periksa koneksi internetmu, lalu coba lagi."
        >
          <button type="button" class="es-btn" @click="fetchStores">Coba lagi</button>
        </EmptyShelf>

        <template v-else>
          <section
            v-if="adaKoordinat && geo !== 'unsupported' && !storeQuery.trim()"
            class="sx-near"
            aria-live="polite"
          >
            <template v-if="geo === 'idle'">
              <button type="button" class="sx-near-btn" @click="locate">Cari store terdekat</button>
              <p class="sx-near-note">
                Lokasimu hanya dipakai di perangkat ini, tidak dikirim ke server.
              </p>
            </template>

            <p v-else-if="geo === 'locating'" class="sx-near-note">Mencari lokasimu...</p>

            <template v-else-if="geo === 'ready' && nearby.length">
              <h2 class="sx-near-title">Terdekat darimu</h2>
              <ul class="sx-near-list">
                <li v-for="s in nearby" :key="s.kode">
                  <button
                    type="button"
                    class="sx-row"
                    @click="pilihStore(s.kode)"
                    @pointerenter="prefetchStok(s.kode)"
                    @focus="prefetchStok(s.kode)"
                  >
                    <span class="sx-name">{{ s.nama }}</span>
                    <span class="sx-tail">
                      <span class="sx-km">{{ formatJarak(s.km) }}</span>
                      <span class="sx-go" aria-hidden="true"></span>
                    </span>
                  </button>
                </li>
              </ul>
            </template>

            <p v-else-if="geo === 'ready'" class="sx-near-note">
              Tidak ada store dalam {{ NEAR_MAX_KM }} km dari lokasimu. Pilih dari daftar di bawah.
            </p>

            <template v-else>
              <p class="sx-near-note">{{ pesanGeo }}</p>
              <button v-if="geo !== 'denied'" type="button" class="sx-near-btn" @click="locate">
                Coba lagi
              </button>
            </template>
          </section>

          <label v-if="stores.length > 8" class="sx-find">
            <span class="sx-sr">Cari store</span>
            <input
              v-model="storeQuery"
              type="search"
              placeholder="Cari nama store"
              autocomplete="off"
              enterkeyhint="search"
            />
          </label>

          <ul v-if="storesShown.length" class="sx-list">
            <li
              v-for="(s, i) in storesShown"
              :key="s.kode"
              class="sx-item k-enter"
              :style="{ '--i': i % 12 }"
            >
              <button
                type="button"
                class="sx-row"
                @click="pilihStore(s.kode)"
                @pointerenter="prefetchStok(s.kode)"
                @focus="prefetchStok(s.kode)"
              >
                <span class="sx-name">{{ s.nama }}</span>
                <span class="sx-go" aria-hidden="true"></span>
              </button>
            </li>
          </ul>

          <div v-else-if="storeQuery.trim()" class="k-state">
            <div class="k-state-title">Tidak ada store “{{ storeQuery.trim() }}”</div>
            <button type="button" class="sx-clear" @click="storeQuery = ''">Hapus pencarian</button>
          </div>
          <div v-else class="k-state">
            <div class="k-state-title">Belum ada store yang ditampilkan</div>
          </div>
        </template>
      </main>
    </template>

    <!-- ============ PILIH KAIN ============ -->
    <main v-else-if="phase === 'category'" class="k-container">
      <p class="k-hint">
        {{
          fromPremium
            ? "Pilih kain premium yang ingin dilihat."
            : "Pilih jenis kain yang ingin dilihat."
        }}
      </p>

      <div v-if="isLoading" class="k-cat-grid" aria-busy="true" aria-label="Memuat jenis kain">
        <div v-for="n in 8" :key="n" class="k-skel k-skel-cat"></div>
      </div>

      <EmptyShelf
        v-else-if="hasError"
        :dark="fromPremium"
        eyebrow="Koneksi terputus"
        title="Stok belum bisa dimuat"
        text="Periksa koneksi internetmu, lalu coba lagi."
      >
        <button type="button" class="es-btn" @click="loadStok(tokoParam, true)">Coba lagi</button>
      </EmptyShelf>

      <EmptyShelf
        v-else-if="!products.length"
        :dark="fromPremium"
        :eyebrow="fromPremium ? 'Belum tersedia' : 'Rak kosong'"
        :title="fromPremium ? 'Belum ada kain premium di store ini' : 'Belum ada stok di store ini'"
        :text="
          fromPremium
            ? 'Coba store lain untuk koleksi premiumnya.'
            : 'Coba store lain, atau lihat katalog untuk koleksi lengkapnya.'
        "
      >
        <button v-if="fromPremium" type="button" class="es-btn" @click="goBack">
          Pilih store lain
        </button>
        <router-link v-else to="/katalog" class="es-btn">Lihat katalog</router-link>
      </EmptyShelf>

      <div v-else class="k-cat-grid">
        <button class="k-cat-card k-enter" style="--i: 0" @click="pilihKategori('ALL')">
          <div class="k-cat-cover k-cat-cover--mosaic">
            <img
              v-for="(k, n) in kategoriList.filter((x) => x.cover).slice(0, 4)"
              :key="n"
              :src="k.cover!"
              alt=""
              loading="lazy"
              decoding="async"
              @load="onImgLoad"
            />
          </div>
          <div class="k-cat-body">
            <div class="k-cat-name">{{ fromPremium ? "SEMUA PREMIUM" : "SEMUA" }}</div>
            <div class="k-cat-count">{{ products.length }} model</div>
          </div>
        </button>

        <button
          v-for="(kat, i) in kategoriList"
          :key="kat.nama"
          class="k-cat-card k-enter"
          :style="{ '--i': (i + 1) % 12 }"
          @click="pilihKategori(kat.nama)"
        >
          <div class="k-cat-cover">
            <img
              v-if="kat.cover && !imgFailed['cat-' + kat.nama]"
              :src="kat.cover"
              :alt="kat.nama"
              loading="lazy"
              decoding="async"
              @load="onImgLoad"
              @error="imgFailed['cat-' + kat.nama] = true"
            />
            <ProductPlaceholder v-else />
          </div>
          <div class="k-cat-body">
            <div class="k-cat-name">{{ kat.nama }}</div>
            <div class="k-cat-count">{{ kat.jumlah }} model</div>
          </div>
        </button>
      </div>
    </main>

    <!-- ============ PRODUK ============ -->
    <main v-else class="k-container">
      <div class="st-filters">
        <div class="k-lengan">
          <button
            v-for="opt in lenganOptions"
            :key="opt.value"
            class="k-lengan-btn"
            :class="{ 'k-lengan-btn--active': lengan === opt.value }"
            @click="lengan = opt.value"
          >
            {{ opt.label }}
          </button>
        </div>
        <div class="sx-search" role="search">
          <v-icon class="sx-search-icon" size="20">mdi-magnify</v-icon>
          <input
            v-model="search"
            type="search"
            class="sx-search-input"
            placeholder="Cari nama / kode warna..."
            autocomplete="off"
            autocapitalize="off"
            spellcheck="false"
            enterkeyhint="search"
            aria-label="Cari produk"
          />
          <button
            v-if="search"
            type="button"
            class="sx-search-clear"
            aria-label="Hapus pencarian"
            @click="search = ''"
          >
            <v-icon size="16">mdi-close</v-icon>
          </button>
        </div>
      </div>

      <div v-if="isLoading" class="k-grid">
        <div v-for="n in 8" :key="n" class="k-skel k-skel-card"></div>
      </div>
      <EmptyShelf
        v-else-if="hasError"
        :dark="fromPremium"
        eyebrow="Koneksi terputus"
        title="Stok belum bisa dimuat"
        text="Periksa koneksi internetmu, lalu coba lagi."
      >
        <button type="button" class="es-btn" @click="loadStok(tokoParam, true)">Coba lagi</button>
      </EmptyShelf>
      <EmptyShelf
        v-else-if="!filtered.length"
        :dark="fromPremium"
        :eyebrow="kosongPremium ? 'Belum tersedia' : 'Tidak ada hasil'"
        :title="kosongPremium ? 'Kain ini belum ada di store ini' : 'Barang tidak ketemu'"
        :text="
          kosongPremium
            ? 'Pilih kain premium lain, atau coba store lain.'
            : 'Coba kata kunci lain, atau ubah filter lengan.'
        "
      >
        <button v-if="kosongPremium" type="button" class="es-btn" @click="goBack">
          Pilih kain lain
        </button>
        <button v-else-if="search" type="button" class="es-btn" @click="search = ''">
          Hapus pencarian
        </button>
      </EmptyShelf>
      <template v-else>
        <div class="k-count">{{ filtered.length }} model</div>
        <div class="k-grid">
          <article
            v-for="(p, i) in visible"
            :key="p.kode"
            class="k-card k-enter"
            :style="{ '--i': i % 12 }"
            tabindex="0"
            @click="openDetail(p)"
            @keydown.enter="openDetail(p)"
          >
            <div class="k-card-img">
              <div v-if="p.gambar && !imgFailed[p.kode]" class="k-img-loading"></div>
              <img
                v-if="p.gambar && !imgFailed[p.kode]"
                :src="p.gambar"
                :alt="p.nama"
                class="k-img"
                loading="lazy"
                decoding="async"
                @load="onImgLoad"
                @error="imgFailed[p.kode] = true"
              />
              <ProductPlaceholder v-else class="k-ph" />
              <span v-if="totalState(p.totalStok) === 'out'" class="st-badge st-badge--out"
                >Habis</span
              >
              <span v-else-if="totalState(p.totalStok) === 'low'" class="st-badge st-badge--low">
                Sisa sedikit
              </span>
              <span v-if="p.promoPersen > 0" class="k-promo-badge">-{{ p.promoPersen }}%</span>
            </div>
            <div class="k-card-body">
              <h3 class="k-card-name">{{ p.nama }}</h3>
              <div v-if="p.promoPersen > 0" class="k-card-price k-card-price--promo">
                <span>{{ formatHarga(p.promoMin, p.promoMax) }}</span>
                <s class="k-price-old">{{ formatHarga(p.hargaMin, p.hargaMax) }}</s>
              </div>
              <div v-else-if="formatHarga(p.hargaMin, p.hargaMax)" class="k-card-price">
                {{ formatHarga(p.hargaMin, p.hargaMax) }}
              </div>
              <div v-else class="k-card-price k-card-price--na">Hubungi store untuk harga</div>
              <div class="st-stock" :class="`st-stock--${totalState(p.totalStok)}`">
                <i></i>{{ totalLabel(p.totalStok) }}
              </div>
            </div>
          </article>
        </div>
        <div :ref="setSentinel" class="k-sentinel"></div>
      </template>
    </main>

    <SiteFooter max-width="1360px" :dark="fromPremium" />

    <!-- ============ PANEL DETAIL ============ -->
    <Teleport to="body">
      <Transition name="k-drawer">
        <div
          v-if="detailVisible && selected"
          class="k-drawer-wrap"
          @click.self="detailVisible = false"
        >
          <aside
            class="k-detail k-drawer"
            :class="{ 'k-detail--premium': fromPremium }"
            role="dialog"
            aria-modal="true"
          >
            <div
              class="k-detail-bar"
              style="background: linear-gradient(135deg, #d32f2f 0%, #b71c1c 100%)"
            >
              <span class="k-detail-bar-title">{{ currentStore?.nama || "Stok Store" }}</span>
              <v-spacer />
              <v-btn
                icon="mdi-close"
                color="white"
                variant="text"
                size="small"
                aria-label="Tutup"
                @click="detailVisible = false"
              />
            </div>

            <div class="k-drawer-body">
              <div class="k-detail-layout">
                <div class="k-detail-media">
                  <v-carousel
                    v-if="detailImages.length"
                    height="100%"
                    hide-delimiter-background
                    :hide-delimiters="detailImages.length < 2"
                    :show-arrows="detailImages.length > 1 ? 'hover' : false"
                    class="k-carousel"
                  >
                    <v-carousel-item v-for="(src, i) in detailImages" :key="i">
                      <v-img :src="src" cover height="100%">
                        <template #error>
                          <div class="k-img-broken">
                            <v-icon size="40" color="grey">mdi-image-broken-variant</v-icon>
                          </div>
                        </template>
                      </v-img>
                    </v-carousel-item>
                  </v-carousel>
                  <div v-else class="k-carousel"><ProductPlaceholder /></div>
                </div>

                <div class="k-detail-info">
                  <h2 class="k-detail-name">{{ selected.nama }}</h2>
                  <div class="st-code">Kode: {{ selected.kode }}</div>
                  <div v-if="selectedPromoHarga" class="k-detail-price k-detail-price--promo">
                    {{ selectedPromoHarga }}
                    <s class="k-price-old">{{ selectedHarga }}</s>
                    <span class="k-promo-chip">Promo -{{ selected.promoPersen }}%</span>
                  </div>
                  <div v-else-if="selectedHarga" class="k-detail-price">{{ selectedHarga }}</div>
                  <div v-else class="k-detail-price k-card-price--na">
                    Hubungi store untuk harga
                  </div>

                  <div class="k-detail-label">Harga per ukuran</div>
                  <p class="st-hint">
                    <span class="st-hint--hover">Arahkan kursor ke ukuran</span>
                    <span class="st-hint--touch">Ketuk ukuran</span>
                    untuk melihat sisa stok.
                  </p>
                  <div class="k-price-list">
                    <div
                      v-for="s in selected.sizes"
                      :key="s.ukuran"
                      class="k-price-row st-srow"
                      :class="{
                        'st-srow--out': s.stok <= 0,
                        'st-srow--cart': cartAktif,
                        'is-open': ukuranTerbuka === s.ukuran,
                      }"
                      :tabindex="cartAktif ? undefined : 0"
                      @click="toggleUkuran(s.ukuran)"
                      @keydown.enter.self="toggleUkuran(s.ukuran)"
                    >
                      <span class="k-size">{{ s.ukuran }}</span>
                      <span class="k-price-val" :class="{ 'k-price-val--na': !s.harga }">
                        <template v-if="s.hargaPromo">
                          <s class="k-price-old">{{ rp(s.harga) }}</s>
                          {{ rp(s.hargaPromo) }}
                        </template>
                        <template v-else>{{ s.harga ? rp(s.harga) : "-" }}</template>
                      </span>
                      <span class="st-pill" :class="`st-pill--${sizeState(s.stok)}`">
                        {{ sizeLabel(s.stok) }}
                      </span>
                      <button
                        v-if="cartAktif"
                        type="button"
                        class="st-add"
                        :disabled="!bisaTambah(selected.kode, s)"
                        :aria-label="`Tambah ukuran ${s.ukuran} ke keranjang`"
                        @click.stop="tambahKeranjang(selected, s)"
                      >
                        <v-icon size="18">mdi-cart-plus</v-icon>
                        <span v-if="cart.qtyOf(selected.kode, s.ukuran)" class="st-add-n">
                          {{ cart.qtyOf(selected.kode, s.ukuran) }}
                        </span>
                      </button>
                    </div>
                  </div>

                  <div class="k-note">
                    <v-icon size="16" color="#D32F2F">mdi-information-outline</v-icon>
                    <span>Stok dapat berubah sewaktu-waktu. Hubungi store untuk memastikan.</span>
                  </div>
                </div>
              </div>
            </div>
          </aside>
        </div>
      </Transition>
    </Teleport>

    <v-dialog :model-value="!!bentrok" max-width="380" @update:model-value="bentrok = null">
      <v-card v-if="bentrok" class="st-dlg" :class="{ 'st-dlg--premium': fromPremium }">
        <v-card-title class="st-dlg-title">Ganti store?</v-card-title>
        <v-card-text>
          Keranjangmu berisi barang dari <b>{{ cart.tokoNama }}</b
          >. Satu keranjang hanya untuk satu store. Kosongkan lalu mulai dari
          <b>{{ bentrok.toko.nama }}</b
          >?
        </v-card-text>
        <v-card-actions>
          <v-spacer />
          <v-btn variant="text" class="st-dlg-cancel" @click="bentrok = null">Batal</v-btn>
          <v-btn
            variant="flat"
            :color="fromPremium ? '#d8bd84' : '#b71c1c'"
            :class="fromPremium ? 'st-dlg-ok' : 'text-white'"
            @click="kosongkanLaluTambah"
          >
            Kosongkan dan tambah
          </v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>
  </div>
</template>

<style scoped src="../../styles/katalog.css"></style>

<style scoped>
/* ===== Pilih store ===== */
.sx-hero {
  background: #b71c1c;
  color: #faf6f4;
  padding: 28px 0 10px;
}
.sx-hero-in {
  max-width: 1360px;
  margin: 0 auto;
  padding: 0 16px;
}
.sx-hero-in::after {
  content: "";
  display: block;
  margin-top: 24px;
  border-top: 2px dashed rgba(250, 246, 244, 0.5);
}
.sx-judul {
  max-width: 16ch;
  margin: 0;
  font-family: "Playfair Display Variable", "Playfair Display", Georgia, serif;
  font-size: clamp(30px, 6.4vw, 52px);
  font-weight: 700;
  line-height: 1.08;
  letter-spacing: -0.01em;
}
.sx-lead {
  max-width: 42ch;
  margin: 12px 0 0;
  font-family: "Plus Jakarta Sans Variable", "Plus Jakarta Sans", system-ui, sans-serif;
  font-size: 15px;
  line-height: 1.55;
  color: rgba(250, 246, 244, 0.86);
}
@media (min-width: 600px) {
  .sx-hero {
    padding: 44px 0 12px;
  }
  .sx-hero-in {
    padding: 0 24px;
  }
}

.sx-main {
  padding-top: 20px;
}
.sx-find {
  display: block;
  max-width: 420px;
  margin: 0 0 8px;
}
.sx-find input {
  width: 100%;
  height: 46px;
  padding: 0 14px;
  border: 1px solid #e9dfdb;
  border-radius: 12px;
  background: #fff;
  font: inherit;
  font-size: 16px; /* 16px: mencegah iOS memperbesar layar saat fokus */
  color: #1f1a19;
}
.sx-find input:focus-visible {
  outline: 2px solid #b71c1c;
  outline-offset: 1px;
}
.sx-sr {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip: rect(0 0 0 0);
  white-space: nowrap;
}

.sx-list {
  margin: 0;
  padding: 0;
  list-style: none;
  columns: 1;
  column-gap: 40px;
}
@media (min-width: 720px) {
  .sx-list {
    columns: 2;
  }
}
@media (min-width: 1100px) {
  .sx-list {
    columns: 3;
  }
}
.sx-item {
  break-inside: avoid;
}
.sx-skel {
  height: 44px;
  margin-bottom: 14px;
  break-inside: avoid;
}

.sx-row {
  position: relative;
  display: flex;
  width: 100%;
  min-height: 62px;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 14px 4px;
  border: 0;
  border-bottom: 1px solid #e9dfdb;
  background: none;
  font: inherit;
  text-align: left;
  color: #1f1a19;
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
}
.sx-row::after {
  content: "";
  position: absolute;
  left: 0;
  bottom: -1px;
  width: 100%;
  height: 2px;
  background: #b71c1c;
  transform: scaleX(0);
  transform-origin: left;
  transition: transform 0.28s ease;
}
.sx-name {
  font-family: "Playfair Display Variable", "Playfair Display", Georgia, serif;
  font-size: 20px;
  font-weight: 600;
  line-height: 1.25;
  transition: color 0.2s ease;
}
.sx-go {
  flex: none;
  width: 9px;
  height: 9px;
  margin-right: 6px;
  border-top: 2px solid #b9aca7;
  border-right: 2px solid #b9aca7;
  transform: rotate(45deg);
  transition: transform 0.2s ease, border-color 0.2s ease;
}
.sx-row:focus-visible {
  outline: 2px solid #b71c1c;
  outline-offset: 2px;
}
.sx-row:focus-visible::after {
  transform: scaleX(1);
}
.sx-row:active {
  background: rgba(183, 28, 28, 0.06);
}
@media (hover: hover) {
  .sx-row:hover::after {
    transform: scaleX(1);
  }
  .sx-row:hover .sx-name {
    color: #b71c1c;
  }
  .sx-row:hover .sx-go {
    transform: translateX(4px) rotate(45deg);
    border-color: #b71c1c;
  }
}
@media (prefers-reduced-motion: reduce) {
  .sx-row::after,
  .sx-name,
  .sx-go {
    transition: none;
  }
}

.sx-clear {
  border: 0;
  background: none;
  padding: 6px 2px;
  font: inherit;
  font-size: 13px;
  font-weight: 700;
  color: #b71c1c;
  text-decoration: underline;
  text-underline-offset: 3px;
  cursor: pointer;
}

.st-filters {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-bottom: 14px;
}
.st-filters .sx-search {
  flex: 1 1 240px;
  max-width: 340px;
}

.sx-search {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
  height: 48px;
  padding: 0 7px 0 14px;
  background: #fff;
  border: 1px solid #e9dfdb;
  border-radius: 12px;
  transition: border-color 0.15s ease, box-shadow 0.15s ease;
}
.sx-search:focus-within {
  border-color: #b71c1c;
  box-shadow: 0 0 0 3px rgba(183, 28, 28, 0.12);
}
.sx-search-icon {
  flex-shrink: 0;
  color: #6f6663;
  transition: color 0.15s ease;
}
.sx-search:focus-within .sx-search-icon {
  color: #b71c1c;
}
.sx-search-input {
  flex: 1;
  min-width: 0;
  height: 100%;
  padding: 0;
  font: inherit;
  font-size: 16px; /* 16px mencegah iOS memperbesar layar saat fokus */
  color: #1f1a19;
  background: transparent;
  border: 0;
  outline: 0;
  -webkit-appearance: none;
  appearance: none;
}
.sx-search-input::placeholder {
  color: #9a8f8b;
}
.sx-search-input::-webkit-search-cancel-button,
.sx-search-input::-webkit-search-decoration {
  display: none;
  -webkit-appearance: none;
}
.sx-search-clear {
  flex-shrink: 0;
  width: 34px;
  height: 34px;
  display: grid;
  place-items: center;
  color: #6f6663;
  background: #f3ece9;
  border: 0;
  border-radius: 50%;
  cursor: pointer;
  transition: background 0.15s ease;
}
.sx-search-clear:hover {
  background: #e9dfdb;
}

.k-page--premium .sx-search {
  background: #170e0b;
  border-color: rgba(216, 189, 132, 0.28);
}
.k-page--premium .sx-search:focus-within {
  border-color: #d8bd84;
  box-shadow: 0 0 0 3px rgba(216, 189, 132, 0.16);
}
.k-page--premium .sx-search-icon {
  color: #a8987a;
}
.k-page--premium .sx-search:focus-within .sx-search-icon {
  color: #d8bd84;
}
.k-page--premium .sx-search-input {
  color: #f3e8d2;
}
.k-page--premium .sx-search-input::placeholder {
  color: rgba(243, 232, 210, 0.42);
}
.k-page--premium .sx-search-clear {
  color: #d8bd84;
  background: rgba(216, 189, 132, 0.12);
}
.k-page--premium .sx-search-clear:hover {
  background: rgba(216, 189, 132, 0.22);
}

.st-badge {
  position: absolute;
  top: 0;
  left: 0;
  z-index: 2;
  padding: 3px 9px;
  border-radius: 0 0 10px 0;
  font-size: 10px;
  font-weight: 800;
  color: #fff;
}
.st-badge--low {
  background: #ef6c00;
}
.st-badge--out {
  background: #616161;
}
.st-stock {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 11px;
  font-weight: 700;
  color: #2e7d32;
}
.st-stock i {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: #2e9e5b;
}
.st-stock--low {
  color: #b45309;
}
.st-stock--low i {
  background: #ef6c00;
}
.st-stock--out {
  color: #757575;
}
.st-stock--out i {
  background: #9e9e9e;
}

.st-code {
  margin-bottom: 8px;
  font-size: 11px;
  color: #8a7f7b;
}
.st-srow {
  display: grid;
  grid-template-columns: auto 1fr auto;
  gap: 8px;
}
.st-srow .k-price-val {
  text-align: right;
}
.st-srow--out .k-size {
  opacity: 0.5;
  text-decoration: line-through;
}
.st-pill {
  padding: 2px 8px;
  border-radius: 999px;
  font-size: 10.5px;
  font-weight: 800;
  white-space: nowrap;
  transition: opacity 0.2s ease;
}
.st-pill--ok {
  color: #2e7d32;
  background: #e8f5e9;
}
.st-pill--low {
  color: #b45309;
  background: #fff1e0;
}
.st-pill--out {
  color: #8a8a8a;
  background: #f0f0f0;
}
/* Angka stok per ukuran: tersembunyi sampai baris disorot, difokus, atau diketuk.
   "Habis" tetap terlihat karena itu status, bukan jumlah. */
.st-srow {
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
}
.st-srow:not(.st-srow--out) .st-pill {
  opacity: 0;
}
.st-srow.is-open .st-pill,
.st-srow:focus-within .st-pill {
  opacity: 1;
}
@media (hover: hover) {
  .st-srow:hover .st-pill {
    opacity: 1;
  }
}
@media (prefers-reduced-motion: reduce) {
  .st-pill {
    transition: none;
  }
}
.st-hint {
  margin: -2px 0 8px;
  font-size: 11px;
  color: #8a7f7b;
}
.st-hint--hover {
  display: none;
}
@media (hover: hover) {
  .st-hint--hover {
    display: inline;
  }
  .st-hint--touch {
    display: none;
  }
}
.st-srow--cart {
  grid-template-columns: auto 1fr auto auto;
  align-items: center;
}
.st-add {
  position: relative;
  width: 36px;
  height: 36px;
  display: flex;
  align-items: center;
  justify-content: center;
  border: 1px solid #e9dfdb;
  border-radius: 50%;
  color: #b71c1c;
  background: #fff;
  cursor: pointer;
}
.st-add:active:not(:disabled) {
  transform: scale(0.94);
}
.st-add:disabled {
  opacity: 0.35;
  cursor: not-allowed;
}
.st-add-n {
  position: absolute;
  top: -6px;
  right: -6px;
  min-width: 18px;
  height: 18px;
  padding: 0 5px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 999px;
  font-size: 10px;
  font-weight: 800;
  color: #fff;
  background: #b71c1c;
}

/* ===== Store terdekat ===== */
.sx-near {
  margin: 0 0 22px;
  padding-bottom: 18px;
  border-bottom: 1px dashed #d9cbc5;
}
.sx-near-title {
  margin: 0 0 2px;
  font-size: 13px;
  font-weight: 700;
  color: #6f6663;
}
.sx-near-list {
  max-width: 460px;
  margin: 0;
  padding: 0;
  list-style: none;
}
.sx-near-note {
  margin: 8px 0 0;
  max-width: 52ch;
  font-size: 13px;
  line-height: 1.5;
  color: #6f6663;
}
.sx-near-btn {
  display: inline-flex;
  align-items: center;
  min-height: 44px;
  margin-top: 2px;
  padding: 0 18px;
  border: 1px solid #b71c1c;
  border-radius: 999px;
  background: transparent;
  font: inherit;
  font-size: 14px;
  font-weight: 700;
  color: #b71c1c;
  cursor: pointer;
  transition: background 0.2s ease, color 0.2s ease;
}
.sx-near-btn:hover {
  color: #fff;
  background: #b71c1c;
}
.sx-near-btn:focus-visible {
  outline: 2px solid #b71c1c;
  outline-offset: 2px;
}
.sx-tail {
  display: inline-flex;
  align-items: center;
  gap: 14px;
}
.sx-km {
  font-size: 13px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  color: #b71c1c;
}

/* Dialog Ganti store */
.st-dlg-title {
  font-size: 16px;
  font-weight: 700;
  color: #b71c1c;
}
.st-dlg--premium {
  color: #f3e8d2 !important;
  background: #120a08 !important;
  border: 1px solid rgba(216, 189, 132, 0.35);
}
.st-dlg--premium .st-dlg-title {
  font-family: "Cormorant Variable", Georgia, serif;
  font-size: 20px;
  font-weight: 600;
  color: #e6cf98;
}
.st-dlg--premium :deep(.v-card-title),
.st-dlg--premium :deep(.v-card-text),
.st-dlg--premium :deep(.v-card-actions) {
  background: transparent !important;
}
.st-dlg--premium :deep(.v-card-text) {
  color: rgba(243, 232, 210, 0.85);
}
.st-dlg--premium .st-dlg-cancel {
  color: #d8bd84 !important;
}
.st-dlg-ok {
  color: #1a0d0b !important;
}

/* ===== Tema Premium (datang dari halaman Premium) ===== */
.k-page--premium .sx-hero {
  background: #120a08;
  border-bottom: 1px solid rgba(216, 189, 132, 0.28);
}
.k-page--premium .sx-hero-in::after {
  border-top-color: rgba(216, 189, 132, 0.4);
}
.k-page--premium .sx-judul {
  max-width: 20ch;
  font-family: "Cormorant Variable", Georgia, serif;
  font-weight: 600;
  color: #e6cf98;
}
.k-page--premium .sx-lead {
  font-family: "Jost Variable", system-ui, sans-serif;
  color: rgba(243, 232, 210, 0.72);
}
.k-page--premium .sx-find input {
  background: #170e0b;
  border-color: rgba(216, 189, 132, 0.3);
  color: #f3e8d2;
}
.k-page--premium .sx-find input:focus-visible,
.k-page--premium .sx-row:focus-visible {
  outline-color: #d8bd84;
}
.k-page--premium .sx-row {
  color: #f3e8d2;
  border-bottom-color: rgba(216, 189, 132, 0.18);
}
.k-page--premium .sx-row::after {
  background: #d8bd84;
}
.k-page--premium .sx-row:active {
  background: rgba(216, 189, 132, 0.08);
}
.k-page--premium .sx-name {
  font-family: "Cormorant Variable", Georgia, serif;
  font-size: 23px;
}
.k-page--premium .sx-go {
  border-color: rgba(216, 189, 132, 0.5);
}
.k-page--premium .sx-clear {
  color: #d8bd84;
}
@media (hover: hover) {
  .k-page--premium .sx-row:hover .sx-name {
    color: #e6cf98;
  }
  .k-page--premium .sx-row:hover .sx-go {
    border-color: #d8bd84;
  }
}
.k-page--premium .sx-near {
  border-bottom-color: rgba(216, 189, 132, 0.25);
}
.k-page--premium .sx-near-title,
.k-page--premium .sx-near-note {
  color: rgba(243, 232, 210, 0.6);
}
.k-page--premium .sx-near-btn {
  color: #d8bd84;
  border-color: #d8bd84;
}
.k-page--premium .sx-near-btn:hover {
  color: #1a0d0b;
  background: #d8bd84;
}
.k-page--premium .sx-near-btn:focus-visible {
  outline-color: #d8bd84;
}
.k-page--premium .sx-km {
  color: #d8bd84;
}

/* Status stok: hijau/oranye gelap terlalu redup di latar hitam */
.k-page--premium .st-stock {
  color: #8fd19e;
}
.k-page--premium .st-stock--low {
  color: #f0b062;
}
.k-page--premium .st-stock--out {
  color: rgba(243, 232, 210, 0.45);
}

/* Drawer detail (ter-teleport ke body, jadi selektornya lewat .k-detail--premium) */
.k-detail--premium .st-code {
  color: rgba(243, 232, 210, 0.5);
}
.k-detail--premium .st-hint {
  color: rgba(243, 232, 210, 0.5);
}
.k-detail--premium .st-pill--ok {
  color: #8fd19e;
  background: rgba(46, 158, 91, 0.16);
}
.k-detail--premium .st-pill--low {
  color: #f0b062;
  background: rgba(239, 108, 0, 0.16);
}
.k-detail--premium .st-pill--out {
  color: rgba(243, 232, 210, 0.5);
  background: rgba(243, 232, 210, 0.08);
}
.k-detail--premium .st-add {
  color: #d8bd84;
  background: transparent;
  border-color: rgba(216, 189, 132, 0.4);
}
.k-detail--premium .st-add-n {
  color: #1a0d0b;
  background: #d8bd84;
}
</style>
