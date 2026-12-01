-- La salida debe comenzar durante la vigencia. Su llegada puede cruzar la medianoche.
CREATE OR ALTER FUNCTION dbo.fn_CC_HojaVigente(@Hoja varchar(5), @Hoy date)
RETURNS TABLE AS RETURN
(
    SELECT h.ID_HOJ
    FROM dbo.HOJAS_RUTAS h
    CROSS APPLY dbo.fn_CC_VigenciaFrecuencia(h.ID_FRE_PER, h.FEC_PRO_HOJ) salida
    CROSS APPLY dbo.fn_CC_VigenciaFrecuencia(h.ID_FRE_PER, COALESCE(@Hoy, h.FEC_PRO_HOJ)) hoy
    WHERE h.ID_HOJ = @Hoja
      AND (h.SALIDA_PLAN_UTC IS NULL OR dbo.fn_CC_FechaEcuador(h.SALIDA_PLAN_UTC) = h.FEC_PRO_HOJ)
      AND salida.EST_VIGENCIA = 'VIGENTE'
      AND hoy.EST_VIGENCIA = 'VIGENTE'
);
GO
