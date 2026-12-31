---
"@aurelia/expression-parser": patch
---

Number literals with an exponent, such as `10e3`, `1.5E-3` and `.5e+2`, now parse as numbers instead of throwing AUR0156. String, template and interpolation escapes of the form `\uXXXX`, such as `'a'`, now produce the character instead of the text `uXXXX`. Both were already listed as supported in the expression syntax reference.
