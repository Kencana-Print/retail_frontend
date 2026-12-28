<script setup lang="ts">
import { ref, computed, onMounted, onUnmounted, type FunctionalComponent } from "vue";
import { useRouter, useRoute } from "vue-router";
import { useAuthStore } from "@/stores/authStore";
import logo from "@/assets/logo.png";
import logoRezso from "@/assets/rezso.jpg";
import logoKiddify from "@/assets/kiddify.png";
import { usePasswordDialog } from "@/composables/usePasswordDialog";
import { useWhatsAppDialog } from "@/composables/useWhatsappDialog";
import { useBufferStockDialog } from "@/composables/useBufferStockDialog";
import { useSettingsProcessDialog } from "@/composables/useSettingsProcessDialog";
import { useManualProgramDialog } from "@/composables/useManualProgramDialog";
import { useMemoInternalDialog } from "@/composables/useMemoInternalDialog";
import { useDisplay } from "vuetify";

import IconClipboardList from "~icons/tabler/clipboard-list";
import IconReceipt from "~icons/tabler/receipt";
import IconBuildingStore from "~icons/tabler/building-store";
import IconWallet from "~icons/tabler/wallet";
import IconBuildingWarehouse from "~icons/tabler/building-warehouse";
import IconReportAnalytics from "~icons/tabler/report-analytics";
import IconTool from "~icons/tabler/tool";
import IconBrandWhatsapp from "~icons/tabler/brand-whatsapp";
import IconLock from "~icons/tabler/lock";
import IconLogout from "~icons/tabler/logout";
import IconChevronDown from "~icons/tabler/chevron-down";
import IconMenu2 from "~icons/tabler/menu-2";

interface NavSection {
  title: string;
  items: NavItem[];
}

interface NavItem {
  title?: string;
  to?: string;
  divider?: boolean;
  onClick?: () => void;
  badgeKey?: string;
  items?: NavItem[];
  subItems?: NavItem[];
  isLarge?: boolean;
  sections?: NavSection[];
  model?: { value: boolean };
}

// Stores and composables
const authStore = useAuthStore();
const router = useRouter();
const currentRoute = useRoute();
const logoSrc = computed<string | null>(() => {
  const kode = authStore.userCabang;
  if (kode === "SL1") return null; // Store Sale: tanpa logo sama sekali
  if (kode === "K04") return logoRezso;
  if (kode === "KF1") return logoKiddify;
  return logo;
});

const brandTitle = computed(() => authStore.userCabangInvNama || "Kaosan");
const { smAndDown } = useDisplay();

// Component state
const scrolled = ref(false);
const drawer = ref(false);
const daftarMenu = ref(false);
const transaksiMenu = ref(false);
const operasionalMenu = ref(false); // [BARU]
const piutangMenu = ref(false);
const gudangMenu = ref(false);
const laporanMenu = ref(false);
const fileMenu = ref(false);
const userMenu = ref(false);

// Computed properties
const appBarElevation = computed(() => (scrolled.value ? 2 : 0));
// [FIX DARK MODE] Hapus class manual, gunakan props color dinamis di template
const isScrolled = computed(() => scrolled.value);
const hasOperasionalNotif = computed(() => {
  const n = authStore.notifications;
  return n.sj > 0 || n.mutasi > 0 || n.retur > 0 || n.pinjam > 0;
});
// Navbar transparan di atas banner Home (hanya saat login dan belum di-scroll)
const overHero = computed(
  () => currentRoute.path === "/" && authStore.isAuthenticated && !scrolled.value
);
const userInitial = computed(() => (authStore.userName || "?").charAt(0).toUpperCase());

const hasToolsNotif = computed(() => authStore.notifications.memo > 0);
const hasGudangNotif = computed(() => {
  // Hanya munculkan badge di menu 'Gudang DC' jika user di cabang KDC dan ada retur pending
  return authStore.userCabang === "KDC" && authStore.notifications.retur > 0;
});

const userRoleLabel = computed(() => {
  const cabang = authStore.userCabang?.toUpperCase() || "";
  const name = authStore.userName?.toUpperCase() || "";
  if (name.includes("ADMIN")) return "Administrator";
  if (authStore.user?.isWarehouseUser) return "Gudang";
  if (cabang === "KDC") return "Kantor pusat";
  return "Store";
});

const menuIcons: Record<string, FunctionalComponent> = {
  Daftar: IconClipboardList,
  Transaksi: IconReceipt,
  Operasional: IconBuildingStore,
  Finance: IconWallet,
  "Gudang DC": IconBuildingWarehouse,
  Laporan: IconReportAnalytics,
  Tools: IconTool,
};

const badgeCount = (key?: string): number => {
  if (!key) return 0;
  return Number(authStore.notifications[key as keyof typeof authStore.notifications]) || 0;
};

// Access control helper
const hasAccess = (routeNameOrPath?: string) => {
  if (!routeNameOrPath) return true;
  const authStore = useAuthStore();
  const route = router
    .getRoutes()
    .find((r) => r.name === routeNameOrPath || r.path === routeNameOrPath);
  if (!route) return false;
  if (!route.meta.requiresAuth) return true;
  if (!authStore.isAuthenticated) return false;
  if (route.meta.menuId) return authStore.allowedMenus.includes(route.meta.menuId as string);
  return true;
};

const { openPasswordDialog } = usePasswordDialog();
const { openWhatsAppDialog } = useWhatsAppDialog();
const { openBufferStockDialog } = useBufferStockDialog();
const { openSettingsProcessDialog } = useSettingsProcessDialog();
const { openManualDialog } = useManualProgramDialog();
const { openMemoDialog } = useMemoInternalDialog();

// Menu configuration
// (DATA MENU TETAP SAMA SEPERTI KODE ASLI ANDA, SAYA TIDAK UBAH ISINYA)
const menuItems: NavItem[] = [
  {
    title: "Daftar",
    model: daftarMenu,
    items: [
      { title: "Customer", to: "/daftar/customers" },
      { title: "Member", to: "/daftar/members" },
      { title: "Supplier", to: "/daftar/suppliers" },
      { title: "Sales Counter", to: "/daftar/sales-counters" },
      { title: "Cetak Barcode", to: "/daftar/cetak-barcode" },
    ],
  },
  {
    title: "Transaksi", // Sekarang murni fokus ke Penjualan
    model: transaksiMenu,
    isLarge: true,
    sections: [
      {
        title: "Penjualan",
        items: [
          {
            title: "Penawaran",
            to: "/transaksi/penjualan/penawaran",
          },
          {
            title: "Pengajuan Harga",
            subItems: [
              {
                title: "Pengajuan",
                to: "/transaksi/penjualan/pengajuan/pengajuan-harga",
              },
              {
                title: "Setting Harga",
                to: "/transaksi/penjualan/pengajuan/setting-harga",
              },
            ],
          },
          {
            title: "DTF Pesanan",
            subItems: [
              {
                title: "SO DTF Trial Pesanan",
                to: "/transaksi/penjualan/dtf/so-dtf-trial",
              },
              {
                title: "SO DTF Pesanan",
                to: "/transaksi/penjualan/dtf/so-dtf",
              },
              {
                title: "LHK Jasa",
                to: "/transaksi/penjualan/dtf/lhk-so-dtf",
              },
              {
                title: "Log Mesin DTF",
                to: "/transaksi/penjualan/dtf/log-mesin",
              },
              {
                title: "Dasbor DTF",
                to: "/transaksi/penjualan/dtf/dasbor-dtf",
              },
              {
                title: "Dasbor Bordir",
                to: "/transaksi/penjualan/dtf/dasbor-bordir",
              },
            ],
          },
          {
            title: "DTF Stok",
            subItems: [
              {
                title: "SO DTF Stok",
                to: "/transaksi/penjualan/dtf/so-dtf-stok",
              },
              {
                title: "LHK SO DTF Stok",
                to: "/transaksi/penjualan/dtf/lhk-so-dtf-stok",
              },
            ],
          },
          {
            title: "Surat Pesanan",
            to: "/transaksi/penjualan/surat-pesanan",
          },
          {
            title: "Proforma Invoice",
            to: "/transaksi/penjualan/proforma",
          },
          { title: "Invoice", to: "/transaksi/penjualan/invoice" },
          {
            title: "Pelunasan Invoice",
            to: "/transaksi/penjualan/pelunasan-invoice",
          },
          {
            title: "Retur Jual",
            to: "/transaksi/penjualan/retur-jual",
          },
          {
            title: "Komplain Customer",
            to: "/transaksi/penjualan/komplain-customer",
          },
          {
            title: "Biaya Kirim",
            to: "/transaksi/penjualan/biaya-kirim",
          },
        ],
      },
    ],
  },
  // ==========================================
  // [MENU BARU] OPERASIONAL STORE
  // ==========================================
  {
    title: "Operasional",
    model: operasionalMenu,
    isLarge: true,
    sections: [
      {
        title: "Internal Store",
        items: [
          {
            title: "Panel Seting Buffer",
            to: "/transaksi/internal/panel-buffer-stok",
          },
          {
            title: "Buffer Stok",
            to: "/transaksi/internal/buffer-stok",
          },
          {
            title: "Minta Barang ke DC",
            to: "/transaksi/internal/minta-barang",
          },
          {
            title: "Terima Surat Jalan",
            to: "/transaksi/internal/terima-sj",
            badgeKey: "sj",
          },
          {
            title: "Retur Barang ke DC",
            to: "/transaksi/internal/retur-dc",
            badgeKey: "retur",
          },
          {
            title: "Koreksi Stok",
            to: "/transaksi/internal/koreksi-stok",
          },
          {
            title: "Pengajuan Barcode",
            to: "/transaksi/internal/pengajuan-barcode",
          },
          {
            title: "Peminjaman Barang",
            to: "/transaksi/internal/peminjaman-barang",
            badgeKey: "pinjam",
          },
          {
            title: "Petty Cash Store",
            to: "/transaksi/internal/petty-cash",
          },
          {
            title: "Klerek",
            to: "/transaksi/internal/klerek",
          },
        ],
      },
      {
        title: "Mutasi",
        items: [
          {
            title: "Mutasi Out ke Produksi",
            to: "/transaksi/mutasi/out-produksi",
          },
          {
            title: "Mutasi In dari Produksi",
            to: "/transaksi/mutasi/in-produksi",
          },
          { title: "Mutasi Stok", to: "/transaksi/mutasi/stok" },
          {
            title: "Mutasi Antar Store (Minta)",
            to: "/transaksi/mutasi/store-minta",
          },
          {
            title: "Mutasi Antar Store (Kirim)",
            to: "/transaksi/mutasi/store-kirim",
          },
          {
            title: "Mutasi Antar Store (Terima)",
            to: "/transaksi/mutasi/store-terima",
            badgeKey: "mutasi",
          },
        ],
      },
      {
        title: "Stok Opname",
        items: [
          {
            title: "List HPP Kosong",
            to: "/transaksi/stok-opname/hpp-kosong",
          },
          {
            title: "Setting Tanggal",
            to: "/transaksi/stok-opname/setting-tanggal",
          },
          {
            title: "Master Lokasi",
            to: "/transaksi/stok-opname/lokasi-opname",
          },
          {
            title: "Input Hitung Stok",
            to: "/transaksi/stok-opname/hitung-stok",
          },
          {
            title: "Hitung Stok per Lokasi",
            to: "/transaksi/stok-opname/hitung-per-lokasi",
          },
          {
            title: "Hitung Stok per Operator",
            to: "/transaksi/stok-opname/hitung-per-operator",
          },
          {
            title: "Cek Selisih",
            to: "/transaksi/stok-opname/cek-selisih",
          },
          { title: "Proses", to: "/transaksi/stok-opname/proses" },
        ],
      },
      // ==========================================
      // [PINDAHAN] WORKSHOP KAOSAN SEKARANG DI SINI
      // ==========================================
      {
        title: "Workshop Kaosan",
        items: [
          {
            title: "Mutasi ke Workshop",
            to: "/operasional/workshop/mutasi-workshop",
          },
          {
            title: "Terima Workshop",
            to: "/operasional/workshop/terima-workshop",
          },
          {
            title: "Penyelesaian (LHK)",
            to: "/bordir/penyelesaian",
          },
          {
            title: "Surat Jalan (Kirim Store)",
            to: "/operasional/workshop/sj-workshop",
          },
          {
            title: "Stok Benang/Material",
            to: "/bordir/stok-material",
          },
        ],
      },
    ],
  },
  {
    title: "Finance",
    model: piutangMenu,
    items: [
      { title: "Setoran Pembayaran", to: "/piutang/setoran-pembayaran" },
      { title: "Form Setoran Kasir", to: "/piutang/fsk" },
      { title: "Kartu Piutang", to: "/piutang/kartu-piutang" },
      { divider: true },
      { title: "Potongan", to: "/piutang/potongan" },
      { title: "Refund", to: "/piutang/refund" },
      { divider: true },
      { title: "Klaim Petty Cash", to: "/piutang/klaim-petty-cash" },
    ],
  },
  {
    title: "Gudang DC",
    model: gudangMenu,
    isLarge: true,
    sections: [
      {
        title: "Master Data",
        items: [
          { title: "Jenis Kain", to: "/gudang-dc/master-data/jenis-kain" },
          {
            title: "Warna Kain",
            to: "/gudang-dc/master-data/warna-kain",
          },
          { title: "Lengan", to: "/gudang-dc/master-data/lengan" },
          {
            title: "Barang",
            to: "/gudang-dc/master-data/barang-dc",
          },
          {
            title: "Price List",
            to: "/gudang-dc/master-data/price-list",
          },
          { title: "Promo", to: "/gudang-dc/master-data/promo" },
          {
            title: "Master Barang External",
            to: "/gudang-dc/master-data/barang-external",
          },
          { title: "Admin Katalog", to: "/gudang-dc/master-data/admin-katalog" },
        ],
      },
      {
        title: "Operasional Gudang",
        items: [
          {
            title: "Terima STBJ",
            to: "/gudang-dc/operasional/terima-stbj",
          },
          {
            title: "Packing List / Pra-SJ",
            to: "/gudang-dc/operasional/packing-list",
          },
          {
            title: "Surat Jalan ke Store",
            to: "/gudang-dc/operasional/surat-jalan-store",
          },
          {
            title: "Manifest Pengiriman",
            to: "/gudang-dc/operasional/manifest-kirim",
          },
          {
            title: "Pengambilan Barang",
            to: "/gudang-dc/operasional/ambil-barang",
          },
          {
            title: "Terima Retur dari Store",
            to: "/gudang-dc/operasional/terima-rb",
            badgeKey: "retur",
          },
          {
            title: "Mutasi Stok Antar Gudang",
            to: "/gudang-dc/operasional/mutasi-antar-gudang",
          },
        ],
      },
      {
        title: "Produksi",
        items: [
          {
            title: "Perencanaan Produksi",
            to: "/gudang-dc/produksi/perencanaan-produksi",
          },
          {
            title: "Komitmen Kirim Kaosan",
            to: "/gudang-dc/produksi/komitmen-kirim-kaosan",
          },
          {
            title: "Dasbor SPK Kaosan",
            to: "/gudang-dc/operasional/dasbor-spk",
          },
          {
            title: "Terima dari Gudang Repair",
            to: "/gudang-dc/operasional/terima-repair",
          },
          {
            title: "Permintaan Kaosan",
            to: "/gudang-dc/operasional/minta-accesories",
          },
          {
            title: "QC ke Garmen",
            to: "/gudang-dc/operasional/qc-garmen",
          },
        ],
      },
    ],
  },
  {
    title: "Laporan",
    model: laporanMenu,
    isLarge: true,
    sections: [
      {
        title: "Stok",
        items: [
          { title: "Laporan Stok", to: "/laporan/stok/real-time" },
          { title: "Stok Bahan", to: "/laporan/stok/bahan" },
          { title: "Stok Minus", to: "/laporan/stok/stok-minus" },
          { title: "Mutasi Stok", to: "/laporan/stok/mutasi-stok" },
          { title: "Kartu Stok", to: "/laporan/stok/kartu-stok" },
          { title: "Stok Stagnan", to: "/laporan/stok/stagnan" },
          { title: "Dead Stok", to: "/laporan/stok/dead-stok" },
        ],
      },
      {
        title: "Penjualan",
        items: [
          { title: "Laporan Invoice", to: "/laporan/penjualan/invoice" },
          {
            title: "Penjualan Jasa & Secondary",
            to: "/laporan/penjualan/laporan-penjualan-jasa",
          },
          { title: "Pareto Barang", to: "/laporan/penjualan/pareto" },
          {
            title: "Laporan Lost Order",
            to: "/laporan/penjualan/lost-order",
          },
          {
            title: "Sales vs Target",
            to: "/laporan/penjualan/sales-vs-target",
          },
          {
            title: "Target Achievement",
            to: "/laporan/penjualan/monitoring-achievement",
          },
          {
            title: "Laporan Rekap Penawaran & SO",
            to: "/laporan/penjualan/laporan-produktivitas",
          },
        ],
      },
      {
        title: "Analisa",
        items: [
          { title: "Penjualan Pivot", to: "/laporan/analisa/with-pivot" },
          { title: "Stok Pivot", to: "/laporan/analisa/stok-pivot" },
        ],
      },
      {
        title: "Lain-lain",
        items: [
          {
            title: "List Otorisasi",
            to: "/laporan/lain-lain/list-otorisasi",
          },
          { title: "Saldo Kasir", to: "/laporan/lain-lain/saldo-kasir" },
          {
            title: "Petty Cash",
            to: "/laporan/lain-lain/petty-cash",
          },
          { title: "Audit Log", to: "/laporan/lain-lain/audit-log" },
        ],
      },
    ],
  },
  {
    title: "Tools",
    model: fileMenu,
    items: [
      {
        title: "Manual Program",
        onClick: () => {
          openManualDialog();
          drawer.value = false;
        },
      },
      {
        title: "Memo Internal",
        onClick: () => {
          handleOpenMemo();
          drawer.value = false;
        },
        badgeKey: "memo",
      },
      {
        title: "Update Buffer Stok",
        onClick: () => {
          openBufferStockDialog();
          drawer.value = false;
        },
      },
      {
        title: "Setting",
        onClick: () => {
          openSettingsProcessDialog();
          drawer.value = false;
        },
      },
      {
        title: "Approval Perangkat",
        to: "/tools/approval-mobile",
      },
      { divider: true },
      { title: "User", to: "/file/users" },
    ],
  },
];

// Menu control methods
const closeMenus = () => {
  menuItems.forEach((menu) => {
    if (menu.model && menu.model.value) {
      menu.model.value = false;
    }
  });
  drawer.value = false; // Tutup drawer kalau ada menu yang di-klik di mobile
};

const handleLogout = () => {
  authStore.logout();
  router.push("/login");
};

const handleScroll = () => {
  scrolled.value = window.scrollY > 10;
};

const handleOpenMemo = () => {
  openMemoDialog();

  // Simpan waktu sekarang sebagai tanda sudah dibaca
  const now = new Date().toISOString();
  localStorage.setItem("last_memo_open_at", now);

  // Langsung hilangkan badge di UI secara instan
  authStore.notifications.memo = 0;
};

onMounted(() => {
  window.addEventListener("scroll", handleScroll);
});

onUnmounted(() => {
  window.removeEventListener("scroll", handleScroll);
});
</script>

<template>
  <v-app-bar
    flat
    height="64"
    :elevation="appBarElevation"
    fixed
    :class="['desktop-navbar', { 'navbar-scrolled': isScrolled, 'navbar-over-hero': overHero }]"
  >
    <v-btn
      v-if="smAndDown"
      icon
      variant="text"
      class="mr-2 nav-burger"
      aria-label="Buka menu"
      @click="drawer = !drawer"
    >
      <v-icon :icon="IconMenu2" size="22" />
    </v-btn>
    <RouterLink to="/" class="logo-section">
      <v-avatar v-if="logoSrc" size="32" class="logo-avatar">
        <v-img :src="logoSrc" alt="Logo Cabang" cover />
      </v-avatar>
      <div class="brand-info">
        <span class="brand-title">{{ brandTitle }}</span>
        <span class="brand-subtitle d-none d-sm-flex">Retail Management System</span>
      </div>
    </RouterLink>

    <v-spacer />

    <nav class="main-navigation d-none d-md-flex">
      <template v-for="menu in menuItems" :key="menu.title">
        <v-menu
          v-if="menu.model && !menu.isLarge && (!('to' in menu) || hasAccess(menu.to as string))"
          v-model="menu.model.value"
          offset-y
          :close-on-content-click="false"
          :max-width="menu.title === 'Transaksi' ? 1200 : menu.title === 'Gudang DC' ? 1400 : 1000"
          transition="fade-transition"
          class="nav-menu"
          location="bottom center"
          origin="top center"
        >
          <template #activator="{ props }">
            <v-badge
              color="error"
              dot
              :model-value="
                (menu.title === 'Operasional' && hasOperasionalNotif) ||
                (menu.title === 'Tools' && hasToolsNotif) ||
                (menu.title === 'Gudang DC' && hasGudangNotif)
              "
              offset-x="10"
              offset-y="10"
            >
              <v-btn variant="text" v-bind="props" class="nav-button">
                {{ menu.title }}
              </v-btn>
            </v-badge>
          </template>

          <v-card class="nav-dropdown" elevation="8">
            <v-list class="nav-list" density="comfortable">
              <template
                v-for="(item, index) in (menu.items ?? []).filter((i) => !i.to || hasAccess(i.to))"
                :key="index"
              >
                <v-divider v-if="item.divider" class="nav-divider" />

                <v-list-group
                  v-else-if="'subItems' in item"
                  :value="item.title"
                  class="nav-list-group"
                >
                  <template #activator="{ props }">
                    <v-list-item v-bind="props" class="nav-list-item">
                      <v-list-item-title>{{ item.title }}</v-list-item-title>
                    </v-list-item>
                  </template>

                  <template
                    v-for="subItem in ((item.subItems as NavItem[] | undefined) ?? []).filter(si => hasAccess(si.to))"
                    :key="subItem.title"
                  >
                    <v-list-group
                      v-if="subItem.subItems"
                      :value="subItem.title"
                      class="nav-list-group nested"
                    >
                      <template #activator="{ props }">
                        <v-list-item v-bind="props" class="nav-list-item nested">
                          <v-list-item-title>{{ subItem.title }}</v-list-item-title>
                        </v-list-item>
                      </template>
                      <v-list-item
                        v-for="subSubItem in subItem.subItems.filter((ssi) => hasAccess(ssi.to))"
                        :key="subSubItem.title"
                        :to="subSubItem.to"
                        class="nav-list-item deep-nested"
                        @click="closeMenus"
                      >
                        <v-list-item-title>{{ subSubItem.title }}</v-list-item-title>
                      </v-list-item>
                    </v-list-group>

                    <v-list-item
                      v-else
                      :to="subItem.to"
                      class="nav-list-item sub"
                      @click="closeMenus"
                    >
                      <v-list-item-title>{{ subItem.title }}</v-list-item-title>
                    </v-list-item>
                  </template>
                </v-list-group>

                <v-list-item
                  v-else
                  :to="item.to"
                  @click="
                    () => {
                      if (item.onClick) item.onClick();
                      closeMenus();
                    }
                  "
                >
                  <v-list-item-title>{{ item.title }}</v-list-item-title>
                  <template v-if="badgeCount(item.badgeKey) > 0" #append>
                    <span class="nav-count">{{ badgeCount(item.badgeKey) }}</span>
                  </template>
                </v-list-item>
              </template>
            </v-list>
          </v-card>
        </v-menu>

        <v-menu
          v-else-if="menu.model && menu.isLarge"
          v-model="menu.model.value"
          offset-y
          :max-width="menu.title === 'Gudang DC' ? 1200 : 1000"
          transition="fade-transition"
          :close-on-content-click="false"
          class="nav-menu large"
        >
          <template #activator="{ props }">
            <v-badge
              color="error"
              dot
              :model-value="
                (menu.title === 'Operasional' && hasOperasionalNotif) ||
                (menu.title === 'Tools' && hasToolsNotif) ||
                (menu.title === 'Gudang DC' && hasGudangNotif)
              "
              offset-x="10"
              offset-y="10"
            >
              <v-btn variant="text" v-bind="props" class="nav-button">
                {{ menu.title }}
              </v-btn>
            </v-badge>
          </template>

          <v-card class="large-nav-dropdown" elevation="8">
            <v-container fluid class="pa-4">
              <v-row>
                <v-col
                  v-for="section in menu.sections ?? []"
                  :key="section.title"
                  :cols="12 / (menu.sections?.length || 1)"
                  class="section-col"
                >
                  <div class="section-header">
                    <h4 class="section-title">{{ section.title }}</h4>
                  </div>

                  <v-list density="compact" class="section-list">
                    <template
                      v-for="item in section.items.filter((i) => !i.to || hasAccess(i.to))"
                      :key="item.title"
                    >
                      <v-list-group
                        v-if="item.subItems"
                        :value="item.title"
                        class="section-list-group"
                      >
                        <template #activator="{ props }">
                          <v-list-item
                            v-bind="props"
                            :title="item.title"
                            class="section-list-item"
                          />
                        </template>
                        <template
                          v-for="subItem in (item.subItems ?? []).filter((si) => hasAccess(si.to))"
                          :key="subItem.title"
                        >
                          <v-list-group
                            v-if="'subItems' in subItem && Array.isArray((subItem as any).subItems)"
                            :value="subItem.title"
                            class="section-list-group nested"
                          >
                            <template #activator="{ props }">
                              <v-list-item v-bind="props" class="section-list-item nested">
                                <v-list-item-title>{{ subItem.title }}</v-list-item-title>
                              </v-list-item>
                            </template>
                            <v-list-item
                              v-for="subSubItem in ((subItem.subItems as NavItem[] | undefined) ?? []).filter(ssi => hasAccess(ssi.to))"
                              :key="subSubItem.title"
                              :to="subSubItem.to"
                              class="section-list-item deep-nested"
                              @click="closeMenus"
                            >
                              <v-list-item-title>{{ subSubItem.title }}</v-list-item-title>
                            </v-list-item>
                          </v-list-group>
                          <v-list-item
                            v-else
                            :to="subItem.to"
                            class="section-list-item sub"
                            @click="closeMenus"
                          >
                            <v-list-item-title>{{ subItem.title }}</v-list-item-title>
                          </v-list-item>
                        </template>
                      </v-list-group>
                      <v-list-item
                        v-else
                        :to="item.to"
                        class="section-list-item"
                        @click="closeMenus"
                      >
                        <v-list-item-title>{{ item.title }}</v-list-item-title>
                        <template v-if="badgeCount(item.badgeKey) > 0" #append>
                          <span class="nav-count">{{ badgeCount(item.badgeKey) }}</span>
                        </template>
                      </v-list-item>
                    </template>
                  </v-list>
                </v-col>
              </v-row>
            </v-container>
          </v-card>
        </v-menu>
      </template>
    </nav>

    <v-spacer />

    <v-menu v-model="userMenu" offset-y transition="fade-transition" class="user-menu">
      <template #activator="{ props }">
        <v-btn variant="text" v-bind="props" class="user-button">
          <v-avatar color="primary" variant="tonal" size="28" class="user-avatar">
            <span class="user-initial">{{ userInitial }}</span>
          </v-avatar>
          <span class="user-name">{{ authStore.userName }}</span>
          <v-icon :icon="IconChevronDown" size="16" class="user-chevron" />
        </v-btn>
      </template>

      <v-card class="user-dropdown" elevation="8">
        <v-list class="user-list">
          <v-list-item class="user-profile-item">
            <template #prepend>
              <v-avatar color="primary" variant="tonal" size="32">
                <span class="user-initial">{{ userInitial }}</span>
              </v-avatar>
            </template>
            <v-list-item-title class="user-profile-name">{{
              authStore.userName
            }}</v-list-item-title>
            <v-list-item-subtitle class="user-profile-branch">
              {{ userRoleLabel }}, {{ authStore.userCabang }}
            </v-list-item-subtitle>
          </v-list-item>

          <v-divider class="user-divider" />

          <v-list-item
            @click="openWhatsAppDialog"
            :prepend-icon="IconBrandWhatsapp"
            class="user-menu-item"
          >
            <v-list-item-title>Tautkan WhatsApp</v-list-item-title>
          </v-list-item>

          <v-list-item @click="openPasswordDialog" :prepend-icon="IconLock" class="user-menu-item">
            <v-list-item-title>Ganti Password</v-list-item-title>
          </v-list-item>

          <v-divider class="user-divider" />

          <v-list-item
            @click="handleLogout"
            :prepend-icon="IconLogout"
            class="user-menu-item logout"
          >
            <v-list-item-title>Logout</v-list-item-title>
          </v-list-item>
        </v-list>
      </v-card>
    </v-menu>
  </v-app-bar>

  <v-navigation-drawer v-model="drawer" temporary location="left" width="300" class="mobile-drawer">
    <v-list-item class="py-4">
      <template #prepend>
        <v-avatar color="primary" variant="tonal" size="40">
          <span class="user-initial">{{ userInitial }}</span>
        </v-avatar>
      </template>
      <v-list-item-title class="font-weight-bold text-subtitle-1">{{
        authStore.userName
      }}</v-list-item-title>
      <v-list-item-subtitle>{{ userRoleLabel }}, {{ authStore.userCabang }}</v-list-item-subtitle>
    </v-list-item>

    <v-divider></v-divider>

    <v-list density="compact" nav>
      <template v-for="menu in menuItems" :key="menu.title">
        <v-list-group
          v-if="!menu.isLarge"
          :value="menu.title"
          :prepend-icon="menuIcons[menu.title ?? '']"
        >
          <template #activator="{ props }">
            <v-list-item v-bind="props">
              <v-list-item-title class="font-weight-medium">{{ menu.title }}</v-list-item-title>
            </v-list-item>
          </template>

          <template
            v-for="(item, i) in (menu.items ?? []).filter((i) => !i.to || hasAccess(i.to))"
            :key="i"
          >
            <v-divider v-if="item.divider" />
            <v-list-item v-else :to="item.to" @click="item.onClick ? item.onClick() : closeMenus()">
              <v-list-item-title>{{ item.title }}</v-list-item-title>
            </v-list-item>
          </template>
        </v-list-group>

        <v-list-group v-else :value="menu.title" :prepend-icon="menuIcons[menu.title ?? '']">
          <template #activator="{ props }">
            <v-list-item v-bind="props">
              <v-list-item-title class="font-weight-medium">{{ menu.title }}</v-list-item-title>
            </v-list-item>
          </template>

          <template v-for="section in menu.sections" :key="section.title">
            <v-list-subheader class="font-weight-bold mt-2" style="color: #b71c1c">{{
              section.title
            }}</v-list-subheader>
            <template
              v-for="item in section.items.filter((i) => !i.to || hasAccess(i.to))"
              :key="item.title"
            >
              <v-list-group v-if="item.subItems" :value="item.title" class="pl-2">
                <template #activator="{ props }">
                  <v-list-item v-bind="props">
                    <v-list-item-title>{{ item.title }}</v-list-item-title>
                  </v-list-item>
                </template>
                <v-list-item
                  v-for="sub in item.subItems.filter((s) => !s.to || hasAccess(s.to))"
                  :key="sub.title"
                  :to="sub.to"
                  @click="closeMenus"
                >
                  <v-list-item-title>{{ sub.title }}</v-list-item-title>
                </v-list-item>
              </v-list-group>

              <v-list-item v-else :to="item.to" class="pl-4" @click="closeMenus">
                <v-list-item-title>{{ item.title }}</v-list-item-title>
              </v-list-item>
            </template>
          </template>
        </v-list-group>
      </template>

      <v-divider class="my-2"></v-divider>
      <v-list-subheader class="font-weight-bold text-grey-darken-1">Akun Saya</v-list-subheader>
      <v-list-item
        @click="
          openWhatsAppDialog();
          drawer = false;
        "
        :prepend-icon="IconBrandWhatsapp"
      >
        <v-list-item-title>Tautkan WhatsApp</v-list-item-title>
      </v-list-item>
      <v-list-item
        @click="
          openPasswordDialog();
          drawer = false;
        "
        :prepend-icon="IconLock"
      >
        <v-list-item-title>Ganti Password</v-list-item-title>
      </v-list-item>
      <v-list-item @click="handleLogout" :prepend-icon="IconLogout" class="text-error">
        <v-list-item-title>Logout</v-list-item-title>
      </v-list-item>
    </v-list>
  </v-navigation-drawer>
</template>

<style scoped>
/* Main navbar styling */
.desktop-navbar {
  border-bottom: 2px solid rgba(183, 28, 28, 0.35) !important;
  background-color: rgba(var(--v-theme-surface), 0.85) !important;
  backdrop-filter: blur(12px);
  transition: all 0.3s cubic-bezier(0.4, 0, 0.2, 1);
}

.navbar-scrolled {
  background-color: rgba(var(--v-theme-surface), 0.98) !important;
  box-shadow: 0 4px 20px rgba(0, 0, 0, 0.05);
}

/* Logo section */
.logo-section {
  display: flex;
  align-items: center;
  text-decoration: none;
  padding: 8px 12px;
  border-radius: 8px;
  transition: background-color 0.2s ease;
  margin-right: 24px;
  background-color: rgba(183, 28, 28, 0.05);
}

.logo-section:hover {
  background-color: rgba(var(--v-theme-primary), 0.04);
}

.logo-avatar {
  margin-right: 12px;
}

.brand-info {
  display: flex;
  flex-direction: column;
  line-height: 1.2;
}

.brand-title {
  font-size: 1.1rem;
  font-weight: 700;
  color: #b71c1c;
  letter-spacing: -0.03em;
  line-height: 1.2;
}

.brand-subtitle {
  font-size: 0.7rem;
  color: rgba(var(--v-theme-on-surface), 0.6);
  font-weight: 500;
  letter-spacing: 0.02em;
}

/* Main navigation */
.main-navigation {
  display: flex;
  align-items: center;
  gap: 8px;
}

.nav-button {
  height: 38px;
  padding: 0 16px;
  font-weight: 600;
  font-size: 0.875rem;
  color: rgb(var(--v-theme-on-surface));
  border-radius: 8px;
  text-transform: none;
  letter-spacing: 0.01em;
  transition: all 0.2s ease;
}

.nav-button:hover {
  background-color: rgba(183, 28, 28, 0.08);
  color: #b71c1c;
}

.nav-button.v-btn--active {
  background-color: rgba(183, 28, 28, 0.12);
  color: #b71c1c;
}

/* Dropdown styling */
.nav-dropdown,
.large-nav-dropdown {
  border-radius: 12px;
  border: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
  overflow: hidden;
  background-color: rgba(var(--v-theme-surface), 0.95);
  backdrop-filter: blur(16px);
  box-shadow: 0 10px 30px -10px rgba(0, 0, 0, 0.15);
}

.nav-list,
.section-list,
.user-list {
  padding: 8px;
}

.nav-list-item,
.section-list-item,
.user-menu-item {
  min-height: 36px;
  border-radius: 6px;
  margin: 2px 0;
  font-size: 0.875rem;
  transition: all 0.2s ease;
  color: rgb(var(--v-theme-on-surface));
}

.nav-list-item:hover,
.section-list-item:hover,
.user-menu-item:hover {
  background-color: rgba(183, 28, 28, 0.06);
  color: #b71c1c;
}

.nav-list-item.sub,
.section-list-item.sub {
  padding-left: 48px;
}

.nav-list-item.nested,
.section-list-item.nested {
  padding-left: 32px;
}

.nav-list-item.deep-nested,
.section-list-item.deep-nested {
  padding-left: 64px;
}

.nav-divider,
.user-divider {
  margin: 8px 0;
  opacity: 0.6;
}

/* Large dropdown sections */
.section-col {
  padding: 12px;
}

.section-header {
  padding: 4px 12px 8px;
  margin-bottom: 4px;
  border-bottom: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
}

.section-title {
  margin: 0;
  font-size: 0.8rem;
  font-weight: 600;
  color: #b71c1c;
}

/* User menu styling */
.user-button {
  height: 40px;
  padding: 0 12px;
  border-radius: 20px;
  text-transform: none;
  font-weight: 500;
  transition: all 0.2s ease;
}

.user-button:hover {
  background-color: rgba(183, 28, 28, 0.06);
}

.user-avatar {
  margin-right: 8px;
}

.user-name {
  font-size: 0.875rem;
  font-weight: 500;
  color: rgb(var(--v-theme-on-surface));
  margin: 0 4px;
}

.user-chevron {
  color: rgba(var(--v-theme-on-surface), 0.6);
}

.user-dropdown {
  min-width: 200px;
  border-radius: 8px;
  border: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
}

.user-profile-item {
  padding: 12px 16px;
  background-color: rgba(183, 28, 28, 0.05);
}

.user-profile-name {
  font-weight: 600;
  font-size: 0.9rem;
  color: rgb(var(--v-theme-on-surface));
}

.user-menu-item.logout {
  color: #dc2626;
}

.user-menu-item.logout:hover {
  background-color: rgba(220, 38, 38, 0.06);
  color: #dc2626;
}

/* List group styling */
.nav-list-group,
.section-list-group {
  border-radius: 6px;
}

.nav-list-group .v-list-group__items,
.section-list-group .v-list-group__items {
  background-color: rgba(0, 0, 0, 0.02);
  border-radius: 0 0 6px 6px;
}

/* Animations */
.fade-transition-enter-active,
.fade-transition-leave-active {
  transition: opacity 0.2s cubic-bezier(0.4, 0, 0.2, 1);
}

.fade-transition-enter-from,
.fade-transition-leave-to {
  opacity: 0;
}

/* Typography */
.v-list-item-title {
  font-size: 0.875rem;
  font-weight: 500;
  line-height: 1.4;
}

/* Positioning */
.nav-menu .v-overlay__content,
.user-menu .v-overlay__content {
  margin-top: 8px;
}

.nav-menu.large .v-overlay__content {
  position: fixed !important;
  top: 70px !important;
  left: 50% !important;
  transform: translateX(-50%) !important;
  width: auto;
  min-width: 800px;
  max-width: 95vw;
  max-height: 85vh;
  overflow-y: auto;
}

.nav-menu .v-overlay__content {
  position: fixed !important;
  left: 50% !important;
  transform: translateX(-50%) !important;
  top: 72px !important;
}

.section-col {
  min-width: 400px;
  flex: 1;
}

.nav-menu.large .section-col {
  min-width: 380px;
  max-width: 480px;
}

/* Mobile Drawer Styling */
.mobile-drawer .v-list-item-title {
  font-size: 0.85rem !important;
}

@media (min-width: 1200px) {
  .large-nav-dropdown {
    max-width: none;
  }
  .section-col {
    min-width: 250px;
  }
}

/* Navbar transparan di atas banner Home */
.navbar-over-hero {
  background-color: transparent !important;
  border-bottom-color: transparent !important;
  backdrop-filter: none;
}

.navbar-over-hero .logo-section {
  background-color: transparent;
}

.navbar-over-hero .brand-title,
.navbar-over-hero .nav-button,
.navbar-over-hero .user-name,
.navbar-over-hero .user-chevron {
  color: #f3e8d2 !important;
}

.navbar-over-hero .brand-subtitle {
  color: rgba(243, 232, 210, 0.7);
}

.navbar-over-hero .nav-button:hover,
.navbar-over-hero .user-button:hover {
  background-color: rgba(243, 232, 210, 0.14);
}

.navbar-over-hero .user-avatar {
  color: #f3e8d2 !important;
  background: rgba(243, 232, 210, 0.16) !important;
}

.navbar-over-hero :deep(.v-btn--icon) {
  color: #f3e8d2 !important;
}

.user-initial {
  font-size: 12px;
  font-weight: 600;
}

.nav-burger {
  color: #b71c1c;
}

.nav-count {
  min-width: 20px;
  padding: 0 6px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 600;
  line-height: 20px;
  text-align: center;
  font-variant-numeric: tabular-nums;
  color: #fff;
  background: #b71c1c;
}
</style>

<style>
/* Tabler default stroke 2 terlalu tebal untuk tampilan ini */
.v-icon svg path {
  stroke-width: 1.5;
}
</style>
