# LocalPrice V1 limitations

- India (`IN`) and INR are the only target market/currency.
- Supported source currencies are USD, EUR, JPY, KRW, and AED.
- Supported product categories are SaaS, AI tools, developer tools, creator tools, online courses, and gaming.
- The deterministic model uses configurable FX, affordability, product-category, seller-constraint, and local price-point heuristics. It is not AI or machine learning.
- Recommendations do not guarantee higher conversion, revenue, profit, or market fit. Sellers remain responsible for commercial, tax, and legal decisions.
- LocalPrice determines and verifies prices; it does not process, hold, refund, or settle customer payments.
- Quotes expire, are project/mode scoped, and must be refreshed rather than silently reused.
- V1 provides a Node.js SDK only. Other platforms can use REST.
- Enterprise contracts, more countries, A/B testing, e-commerce plugins, revenue share, and enterprise SSO are outside V1.
