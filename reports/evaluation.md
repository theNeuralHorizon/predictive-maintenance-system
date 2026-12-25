# Model Evaluation Report

## Summary Metrics
| Metric | Value |
| :--- | :--- |
| **Accuracy** | 0.9745 |
| **Precision** | 0.5914 |
| **Recall** | 0.8088 |
| **F1-Score** | 0.6832 |
| **ROC-AUC** | 0.9723 |

## What The Numbers Mean
Measured on 2,000 held-out rows, 68 of them failures:
- **Caught:** 55 failures. **Missed:** 13, each one an unplanned stop.
- **False alarms:** 38 of 1,932 healthy rows, each one an inspection that finds nothing.
- The dataset is synthetic, so expect different numbers on real machines.

## Visualizations

### Confusion Matrix
![Confusion Matrix](./confusion_matrix.png)

### ROC Curve
![ROC Curve](./roc_curve.png)
