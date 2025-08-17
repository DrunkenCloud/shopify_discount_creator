import axios from "axios";
import readline from "readline";

const SHOP = "STORE_HERE";
const ACCESS_TOKEN = "ACCESS_TOKEN";

const shopify = axios.create({
  baseURL: `https://${SHOP}.myshopify.com/admin/api/2023-10`,
  headers: {
    "X-Shopify-Access-Token": ACCESS_TOKEN,
    "Content-Type": "application/json"
  }
});

const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout
});

const generatedCodes = new Set();

function askQuestion(prompt) {
  return new Promise(resolve => rl.question(prompt, resolve));
}

async function getAllProductsAndVariants() {
  const resp = await shopify.get('/products.json?fields=id,title,variants');
  return resp.data.products.map(product => ({
    id: product.id,
    title: product.title,
    variants: product.variants.map(v => ({
      id: v.id,
      title: v.title || v.option1 || "Variant"
    }))
  }));
}

function generateUniqueCode(base = "Discount") {
  let code;
  do {
    code = base + Math.floor(Math.random() * 100000);
  } while (generatedCodes.has(code));
  generatedCodes.add(code);
  return code;
}

async function mainMenu() {
  console.log("Create a Shopify Discount Code");

  const type = (await askQuestion("Type (percentage/amount/free_shipping): ")).toLowerCase();
  let valueType, value, appliesShipping = false;

  if (type === "percentage") {
    valueType = "percentage";
    value = '-' + await askQuestion("Enter discount percentage (e.g., 15 for 15%): ");
  } else if (type === "amount") {
    valueType = "fixed_amount";
    value = '-' + await askQuestion("Enter discount amount (e.g., 10 for $10): ");
  } else if (type === "free_shipping") {
    valueType = "shipping";
    value = "0.0";
    appliesShipping = true;
  } else {
    console.log("Invalid type.");
    return rl.close();
  }

  let targetSelection = "all";
  let entitledProductIds = [];
  let entitledVariantIds = [];

  const allOrChosen = await askQuestion("Apply to (all/chosen) items? ");
  if (allOrChosen === "chosen") {
    const products = await getAllProductsAndVariants();
    console.log("Products and Variants:");

    let variantOptions = [];
    products.forEach((product, pIdx) => {
      console.log(`\n${pIdx + 1}: ${product.title}`);
      product.variants.forEach((variant) => {
        const optionIndex = variantOptions.length + 1;
        variantOptions.push({ variantId: variant.id, productId: product.id });
        console.log(`  ${optionIndex}: ${variant.title}`);
      });
    });

    const choices = await askQuestion("Enter comma-separated numbers for chosen variants: ");
    const selectedIndices = choices.split(",")
      .map(x => parseInt(x.trim()))
      .filter(i => i > 0 && i <= variantOptions.length);

    if (selectedIndices.length === 0) {
      console.log("No variants chosen.");
      return rl.close();
    }

    entitledVariantIds = selectedIndices.map(i => variantOptions[i - 1].variantId);
    targetSelection = "entitled";
  }

  const code = generateUniqueCode();

  const priceRuleData = {
    price_rule: {
      title: type === "free_shipping" ? "Free Shipping Discount" : `${value}${valueType === "percentage" ? "%" : "$"} Off`,
      target_type: appliesShipping ? "shipping_line" : "line_item",
      target_selection: targetSelection,
      allocation_method: "across",
      value_type: valueType,
      value: value,
      customer_selection: "all",
      starts_at: new Date().toISOString(),
      ends_at: new Date(Date.now() + 48 * 60 * 60 * 1000).toISOString(),
      usage_limit: 1,
      once_per_customer: true
    }
  };

  if (targetSelection === "entitled") {
    if (entitledVariantIds.length > 0) {
      priceRuleData.price_rule.entitled_variant_ids = entitledVariantIds;
    } else if (entitledProductIds.length > 0) {
      priceRuleData.price_rule.entitled_product_ids = entitledProductIds;
    }
  }

  try {
    const priceRuleResp = await shopify.post('/price_rules.json', priceRuleData);
    const priceRuleId = priceRuleResp.data.price_rule.id;

    const discountCodeData = {
      discount_code: { code }
    };

    const discountResp = await shopify.post(`/price_rules/${priceRuleId}/discount_codes.json`, discountCodeData);
    console.log("Created Discount Code:", discountResp.data.discount_code);
  } catch (err) {
    console.error("Error:", err.response?.data || err.message);
  }

  rl.close();
}

mainMenu();
