<template>
  <div class="demo">
    <p>{{ $t("myPlugin_hello") }}</p>
    <textarea v-model="text" rows="4" />
    <div>
      <button @click="copy">{{ $t("myPlugin_copy") }}</button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref } from "vue";

const text = ref("");
const copy = () => (window as any).$ctool?.copy?.(text.value);
</script>

<style scoped>
.demo { padding: 12px; }
textarea { width: 100%; box-sizing: border-box; }
button { margin-top: 8px; padding: 6px 14px; }
</style>
