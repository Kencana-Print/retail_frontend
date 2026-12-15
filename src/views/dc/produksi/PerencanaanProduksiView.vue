<script setup lang="ts">
import { ref } from "vue";
import PageLayout from "@/components/PageLayout.vue";
import PriorityProductionTab from "@/components/dc/produksi/PriorityProductionTab.vue";
import SpkRecommendationTab from "@/components/dc/produksi/SpkRecommendationTab.vue";
import TemplateKeteranganTab from "@/components/dc/produksi/TemplateKeteranganTab.vue";

const activeTab = ref("priority");
const spkTabRef = ref<InstanceType<typeof SpkRecommendationTab> | null>(null);

const openSpkInfoDialog = () => {
  if (spkTabRef.value) {
    spkTabRef.value.isInfoDialogOpen = true;
  }
};
</script>

<template>
  <PageLayout title="Perencanaan Produksi (PPIC)" icon="mdi-factory">
    <template #header-actions>
      <v-btn
        v-if="activeTab === 'recommendation'"
        size="small"
        variant="tonal"
        color="primary"
        prepend-icon="mdi-information-outline"
        @click="openSpkInfoDialog"
      >
        Kriteria & Rumus SPK
      </v-btn>
    </template>

    <div class="ppic-page">
      <v-tabs v-model="activeTab" color="primary" density="compact" class="ppic-tabs">
        <v-tab value="priority">Prioritas Produksi</v-tab>
        <v-tab value="recommendation">Rekomendasi SPK</v-tab>
        <v-tab value="template">Template Keterangan SPK</v-tab>
      </v-tabs>

      <v-window v-model="activeTab" class="ppic-window">
        <v-window-item value="priority">
          <PriorityProductionTab />
        </v-window-item>

        <v-window-item value="recommendation">
          <SpkRecommendationTab ref="spkTabRef" />
        </v-window-item>

        <v-window-item value="template">
          <TemplateKeteranganTab />
        </v-window-item>
      </v-window>
    </div>
  </PageLayout>
</template>

<style scoped>
.ppic-page {
  display: flex;
  flex-direction: column;
}

.ppic-tabs {
  flex: 0 0 auto;
}

.ppic-window {
  flex: 1 1 0;
  min-height: 0;
  margin-top: 16px;
  overflow: hidden;
}

.ppic-window :deep(.v-window__container),
.ppic-window :deep(.v-window-item) {
  height: 100%;
}
</style>
