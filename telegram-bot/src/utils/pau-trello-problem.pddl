(define (problem plan_1)
  (:domain simple_domain)

  (:objects
    AN-1 AN-2 AN-3 AN-4 AN-5 AN-6 DI-1 DI-2 DI-3 DI-4 DI-5 DI-6 DV-1 DV-2 DV-3 DV-4 DV-5 DV-6 DV-7 DV-8 - task
    paublanco pauknapp pauupc - person
  )

  (:init
    (free paublanco)
(free pauknapp)
(free pauupc)
    
    
  )

  (:goal
    (and
      (completed AN-1)
(completed AN-2)
(completed AN-3)
(completed AN-4)
(completed AN-5)
(completed AN-6)
(completed DI-1)
(completed DI-2)
(completed DI-3)
(completed DI-4)
(completed DI-5)
(completed DI-6)
(completed DV-1)
(completed DV-2)
(completed DV-3)
(completed DV-4)
(completed DV-5)
(completed DV-6)
(completed DV-7)
(completed DV-8)
    )
  )
)
