(define (problem sprint-planning)
    (:domain student-sprints-pddlplus)

    (:objects
        t1 t2 t3 t4 - task
        s1 s2 - student
    )

    (:init
        (not-started t1)
        (not-started t2)
        (not-started t3)
        (not-started t4)
        
        (free s1)
        (free s2)
        
        ;; Costos de les tasques
        (= (task-cost t1) 5.0)
        (= (task-cost t2) 4.0)
        (= (task-cost t3) 6.0)
        (= (task-cost t4) 5.0)
        
        (= (time-spent t1) 0.0)
        (= (time-spent t2) 0.0)
        (= (time-spent t3) 0.0)
        (= (time-spent t4) 0.0)
        
        ;; Configuració inicial de l'Sprint
        (= (sprint-duration) 10.0)
        (= (sprint-time-elapsed) 0.0)
        (= (sprint-count) 0)
        
        ;; Dependències (T2 va després de T1, T4 va després de T3)
        (depends-on t2 t1)
        (depends-on t4 t3)
    )

    (:goal
        (and
            (completed t1)
            (completed t2)
            (completed t3)
            (completed t4)
        )
    )

    ;; L'objectiu ara és minimitzar la quantitat d'Sprints!
    (:metric minimize (sprint-count))
)