from typing import Annotated, List
from pydantic import BaseModel, Field

# Every reading is required. A missing one used to be scored anyway, so a dead
# sensor could come back as a healthy machine.
Reading = Annotated[float, Field(allow_inf_nan=False)]

class MachineData(BaseModel):
    udi: int | None = Field(None, alias="UDI", description="Unique Identifier")
    air_temperature: Reading = Field(..., alias="Air temperature [K]", description="Air temperature in Kelvin")
    process_temperature: Reading = Field(..., alias="Process temperature [K]", description="Process temperature in Kelvin")
    rotational_speed: Reading = Field(..., alias="Rotational speed [rpm]", description="Rotational speed in RPM")
    torque: Reading = Field(..., alias="Torque [Nm]", description="Torque in Nm")
    tool_wear: Reading = Field(..., alias="Tool wear [min]", description="Tool wear in minutes")

    class Config:
        populate_by_name = True
        json_schema_extra = {
            "example": {
                "Air temperature [K]": 298.1,
                "Process temperature [K]": 308.6,
                "Rotational speed [rpm]": 1551,
                "Torque [Nm]": 42.8,
                "Tool wear [min]": 0
            }
        }

class EngineData(BaseModel):
    engine_rpm: Reading = Field(..., description="Engine RPM for Car model")
    oil_pressure_psi: Reading = Field(..., description="Oil pressure for Car model")
    coolant_temp_c: Reading = Field(..., description="Coolant temperature for Car model")
    vibration_level: Reading = Field(..., description="Vibration level for Car model")
    engine_temp_c: Reading = Field(..., description="Engine temperature for Car model")

class SequencePredictionRequest(BaseModel):
    sequence: List[EngineData] = Field(..., min_length=1, description="List of sequential machine data points for RNN inference")

